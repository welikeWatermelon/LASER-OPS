import { useFrame, useLoader, useThree } from '@react-three/fiber/native';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

import type { BattleDirector, BattleEvent } from '@/game/battleDirector';
import type { EnemyRole } from '@/game/enemyBehavior';
import type { Vec3 } from '@/game/types';

import { fitOf, gameDelta, type ModelFit, mountModel } from './modelUtils';
import { armorPlatesLeft, clipFor, droneBob, ENEMY_MODEL_FILE, propellerAngle, seedOf, sentryTurretYaw, trackScroll, yawToFace } from './enemyRig';
import { burstLifeMs, hitBurst, killBurst, type Particle, particleAt } from './wreckFx';

/**
 * 적 5종 3D (dev/orders/002 GFX-03). 세계 좌표(x 동, y 북, z 위, m)에 그대로 놓는다. 카메라는 Battle3D가 폰 방향에 맞춘다.
 * 위치·HP·공격 시각은 BattleDirector에서 매 프레임 읽기만 한다 (판정은 게임 코어).
 */

// require는 Metro 에셋 번호지만, R3F native가 expo-asset으로 바꿔 읽는다. useLoader 타입(문자열 URL)에 맞춰 적는다
const MODELS: Record<EnemyRole, string> = {
  DRONE: require('../../assets/models/enemy/drone/model.glb'),
  RANGED: require('../../assets/models/enemy/sentry/model.glb'),
  CHARGER: require('../../assets/models/enemy/dog/model.glb'),
  TANK: require('../../assets/models/enemy/tank/model.glb'),
  BOSS: require('../../assets/models/enemy/mech/model.glb'),
};
const ROLES = Object.keys(MODELS) as EnemyRole[];

/** 공격 클립을 사격 뒤 이만큼 더 튼다 */
const ATTACK_HOLD_MS = 400;
/** 장갑판이 떨어지는 시간 */
const PLATE_DROP_MS = 450;
/** 쓰러진 적이 남아 있는 시간 (마지막 0.5초에 옅어짐) */
const WRECK_MS = 1500;

export type LayerContext = {
  director: BattleDirector;
  clock: () => number;
  /** 프레임 중 에러 → 2D로 */
  guard: (fn: () => void) => void;
};

type Template = { scene: THREE.Group; clips: THREE.AnimationClip[]; fit: ModelFit };
type Wreck = { id: string; role: EnemyRole; position: Vec3; at: number; radius: number };
type Burst = { origin: Vec3; at: number; particles: Particle[]; life: number };

export function EnemyLayer({ ctx }: { ctx: LayerContext }) {
  const gltfs = useLoader(
    GLTFLoader,
    ROLES.map((r) => MODELS[r]),
  ) as GLTF[];
  const templates = useMemo(() => {
    const out = {} as Record<EnemyRole, Template>;
    ROLES.forEach((role, i) => {
      // 모델 크기를 판정 구 지름(2r)에 맞춘다 (보이는 크기 = 맞는 크기)
      out[role] = { scene: gltfs[i].scene, clips: gltfs[i].animations, fit: fitOf(gltfs[i].scene) };
    });
    return out;
  }, [gltfs]);

  // 셰이더를 미리 만든다: 종류마다 처음 나올 때 전투 도중 멈칫하지 않게
  const { gl, scene: world, camera } = useThree();
  useEffect(() => {
    const warm = new THREE.Group();
    ROLES.forEach((role) => warm.add(cloneSkinned(templates[role].scene)));
    world.add(warm);
    try {
      gl.compile(world, camera);
    } finally {
      world.remove(warm);
    }
  }, [gl, world, camera, templates]);

  // 보이는 적 목록은 바뀔 때만 다시 그린다 (매 프레임 React를 돌리지 않게)
  const [ids, setIds] = useState<{ id: string; role: EnemyRole; radius: number }[]>([]);
  const idsKey = useRef('');
  const [wrecks, setWrecks] = useState<Wreck[]>([]);
  const hitAt = useRef(new Map<string, number>());
  const attackAt = useRef(new Map<string, number>());
  const bursts = useRef<Burst[]>([]);
  // 잔해를 살아 있을 때 크기로 그리려고 기억해 둔다
  const radii = useRef(new Map<string, number>());

  useEffect(
    () =>
      ctx.director.onEvent((event: BattleEvent) => {
        if (event.kind === 'attack') attackAt.current.set(event.enemyId, event.at);
        if (event.kind !== 'hit') return;
        const seed = (event.at * 7919 + seedOf(event.enemyId) * 1000) | 0;
        if (event.killed) {
          hitAt.current.delete(event.enemyId);
          attackAt.current.delete(event.enemyId);
          setWrecks((w) => [
            ...w,
            { id: event.enemyId, role: event.role, position: event.position, at: event.at, radius: radii.current.get(event.enemyId) ?? ROLE_RADIUS_FALLBACK[event.role] },
          ]);
          radii.current.delete(event.enemyId);
          const particles = killBurst(event.role, seed);
          bursts.current.push({ origin: event.position, at: event.at, particles, life: burstLifeMs(particles) });
        } else {
          hitAt.current.set(event.enemyId, event.at);
          // 맞은 자리는 적 표면 조금 앞(카메라 쪽). 큰 적(전차·보스)에서도 모델에 묻히지 않게 반지름을 쓴다
          const [x, y, z] = event.position;
          const lift = (radii.current.get(event.enemyId) ?? ROLE_RADIUS_FALLBACK[event.role]) + 0.05;
          const d = Math.hypot(x, y, z);
          const k = Math.max(0, 1 - lift / Math.max(lift + 0.1, d));
          const particles = hitBurst(seed);
          bursts.current.push({ origin: [x * k, y * k, z * k], at: event.at, particles, life: burstLifeMs(particles) });
        }
      }),
    [ctx.director],
  );

  useFrame(() =>
    ctx.guard(() => {
      const visible = ctx.director.visibleEnemies;
      const key = visible.map((e) => e.id).join(',');
      if (key !== idsKey.current) {
        idsKey.current = key;
        setIds(visible.map((e) => ({ id: e.id, role: e.behavior.role, radius: e.radius })));
        visible.forEach((e) => radii.current.set(e.id, e.radius));
      }
      const now = ctx.clock();
      if (wrecks.some((w) => now - w.at > WRECK_MS)) setWrecks((ws) => ws.filter((w) => now - w.at <= WRECK_MS));
      bursts.current = bursts.current.filter((b) => now - b.at < b.life);
    }),
  );

  return (
    <>
      {ids.map((e) => (
        <EnemyModel key={e.id} id={e.id} role={e.role} radius={e.radius} template={templates[e.role]} ctx={ctx} hitAt={hitAt.current} attackAt={attackAt.current} />
      ))}
      {wrecks.map((w) => (
        <WreckModel key={`wreck-${w.id}`} wreck={w} template={templates[w.role]} ctx={ctx} />
      ))}
      <Particles ctx={ctx} bursts={bursts} />
    </>
  );
}

const ROLE_RADIUS_FALLBACK: Record<EnemyRole, number> = { DRONE: 0.25, RANGED: 0.3, CHARGER: 0.3, TANK: 0.45, BOSS: 0.7 };

function useClipPlayer(scene: THREE.Object3D, clips: THREE.AnimationClip[]) {
  const mixer = useMemo(() => (clips.length > 0 ? new THREE.AnimationMixer(scene) : null), [scene, clips]);
  const playing = useRef<{ key: string; action: THREE.AnimationAction } | null>(null);
  useEffect(() => () => void mixer?.stopAllAction(), [mixer]);
  /** 한 번에 클립 하나 (ViroReact와 같은 규칙) */
  function play(key: string, name: string, loop: boolean, timeScale: number) {
    if (!mixer) return;
    if (playing.current?.key !== key) {
      const clip = clips.find((c) => c.name === name);
      if (!clip) return;
      playing.current?.action.stop();
      const action = mixer.clipAction(clip).reset();
      action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      action.clampWhenFinished = !loop;
      action.play();
      playing.current = { key, action };
    }
    playing.current.action.timeScale = timeScale;
  }
  return { mixer, play };
}

function EnemyModel({
  id,
  role,
  radius,
  template,
  ctx,
  hitAt,
  attackAt,
}: {
  id: string;
  role: EnemyRole;
  radius: number;
  template: Template;
  ctx: LayerContext;
  hitAt: Map<string, number>;
  attackAt: Map<string, number>;
}) {
  const scene = useMemo(() => cloneSkinned(template.scene), [template]);
  const mount = useMemo(() => mountModel(scene, template.fit, radius), [scene, template, radius]);
  const outer = useRef<THREE.Group>(mount);
  outer.current = mount;
  const { mixer, play } = useClipPlayer(scene, template.clips);
  // 게임 시계 기준 프레임 간격 (일시정지하면 클립도 멈춘다)
  const tick = useMemo(() => gameDelta(ctx.clock), [ctx.clock]);
  const seed = useMemo(() => seedOf(id), [id]);
  const parts = useMemo(() => {
    const plates = [1, 2, 3, 4].map((i) => scene.getObjectByName(`ArmorPlate_${i}`) ?? null);
    const tracks: THREE.Mesh[] = [];
    ['Track_L', 'Track_R'].forEach((n) => scene.getObjectByName(n)?.traverse((o) => (o as THREE.Mesh).isMesh && tracks.push(o as THREE.Mesh)));
    const turret = scene.getObjectByName('Turret') ?? null;
    return {
      props: [1, 2, 3, 4].map((i) => scene.getObjectByName(`Propeller_${i}`) ?? null),
      turret,
      turretYaw: turret?.rotation.y ?? 0,
      plates,
      plateRest: plates.map((p) => p?.position.clone() ?? null),
      tracks,
    };
  }, [scene]);
  const plateDroppedAt = useRef<(number | null)[]>([null, null, null, null]);

  useFrame(() =>
    ctx.guard(() => {
      const o = outer.current;
      if (!o) return;
      const e = ctx.director.visibleEnemies.find((x) => x.id === id);
      // 처치되면 다음 목록 갱신 때 빠진다. 그 사이엔 숨김 (잔해가 대신 그려진다)
      if (!e) {
        o.visible = false;
        return;
      }
      const now = ctx.clock();
      const pos = ctx.director.positionOf(e);
      const { stopDistanceM, attackWarnMs } = e.behavior;
      const moving = e.distance > stopDistanceM + 0.01;
      const warning = e.distance <= stopDistanceM && e.nextAttackAt !== null && e.nextAttackAt - now < attackWarnMs;
      const attacking = warning || now - (attackAt.get(id) ?? -Infinity) < ATTACK_HOLD_MS;
      o.position.set(pos[0], pos[1], pos[2]);
      o.rotation.set(0, 0, yawToFace(pos));

      if (role === 'DRONE') {
        o.position.z += droneBob(now, seed);
        parts.props.forEach((p, i) => p && (p.rotation.y = propellerAngle(now, i)));
      }
      if (role === 'RANGED' && parts.turret) parts.turret.rotation.y = parts.turretYaw + sentryTurretYaw(now, attacking, seed);
      if (role === 'TANK') {
        // 궤도: 텍스처가 있으면 무늬를 흘리고, 없으면(자리 표시 모델) 차체만 살짝 떨린다
        const scroll = trackScroll(now, moving);
        parts.tracks.forEach((m) => {
          const map = (m.material as THREE.MeshStandardMaterial).map;
          if (map) map.offset.y = scroll;
        });
        if (moving && parts.tracks.every((m) => !(m.material as THREE.MeshStandardMaterial).map)) o.position.z += Math.sin(now / 35) * 0.004;
        // 장갑판: HP 25%마다 하나씩 떨어진다 (1번부터)
        const left = armorPlatesLeft(ctx.director.hpOf(e), e.maxHp);
        parts.plates.forEach((plate, i) => {
          const rest = parts.plateRest[i];
          if (!plate || !rest) return;
          const dropped = i < 4 - left;
          if (dropped && plateDroppedAt.current[i] === null) plateDroppedAt.current[i] = now;
          const at = plateDroppedAt.current[i];
          if (at === null) return;
          const t = (now - at) / PLATE_DROP_MS;
          plate.visible = t < 1;
          // 모델 좌표(위 +Y)에서 아래로 떨어지며 기운다. 떨어지는 거리는 세계 기준(지름의 1.2배)이라 모델 단위로 바꾼다
          const drop = 1.2 / template.fit.scale;
          plate.position.set(rest.x * (1 + t * 0.6), rest.y - drop * t * t, rest.z * (1 + t * 0.3));
          plate.rotation.x = t * 1.2;
        });
      }
      const clip = clipFor(role, { moving, attacking, hitAt: hitAt.get(id) ?? null, diedAt: null, now });
      if (clip && mixer) {
        play(clip.clip === 'Hit' ? `Hit:${hitAt.get(id)}` : clip.clip, clip.clip, clip.loop, clip.timeScale);
        mixer.update(tick());
      }
    }),
  );

  return <primitive object={mount} />;
}

/** 쓰러진 적: 로봇견·메크는 Death 클립, 나머지는 떨어지거나 기울며 가라앉는다. 마지막에 옅어진다 */
function WreckModel({ wreck, template, ctx }: { wreck: Wreck; template: Template; ctx: LayerContext }) {
  const r = wreck.radius;
  const { scene, materials } = useMemo(() => {
    const s = cloneSkinned(template.scene);
    // 옅어지게 하려면 재질을 따로 가져야 한다 (살아 있는 적과 같이 쓰면 그 적도 옅어진다)
    const mats: THREE.Material[] = [];
    s.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const own = (Array.isArray(m.material) ? m.material : [m.material]).map((mat) => {
        const c = mat.clone();
        c.transparent = true;
        mats.push(c);
        return c;
      });
      m.material = Array.isArray(m.material) ? own : own[0];
    });
    // 전차는 쓰러질 때 HP 0 → 장갑판이 다 떨어진 상태
    if (wreck.role === 'TANK') [1, 2, 3, 4].forEach((i) => s.getObjectByName(`ArmorPlate_${i}`)?.traverse((o) => (o.visible = false)));
    return { scene: s, materials: mats };
  }, [template, wreck.role]);
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  const mount = useMemo(() => mountModel(scene, template.fit, r), [scene, template, r]);
  const outer = useRef<THREE.Group>(mount);
  outer.current = mount;
  const { mixer, play } = useClipPlayer(scene, template.clips);
  // 게임 시계 기준 프레임 간격 (일시정지하면 클립도 멈춘다)
  const tick = useMemo(() => gameDelta(ctx.clock), [ctx.clock]);
  const seed = useMemo(() => seedOf(wreck.id), [wreck.id]);

  useFrame(() =>
    ctx.guard(() => {
      const o = outer.current;
      if (!o) return;
      const t = (ctx.clock() - wreck.at) / 1000;
      const [x, y, z] = wreck.position;
      o.position.set(x, y, z);
      o.rotation.set(0, 0, yawToFace(wreck.position));
      const clip = clipFor(wreck.role, { moving: false, attacking: false, hitAt: null, diedAt: wreck.at, now: ctx.clock() });
      if (clip && mixer) {
        play('Death', clip.clip, clip.loop, clip.timeScale);
        mixer.update(tick());
      } else if (wreck.role === 'DRONE') {
        // 추락: 떨어지며 돈다 (최대 0.9m)
        o.position.z = z - Math.min(0.9, 0.5 * 9.8 * t * t);
        o.rotation.z += seed + t * 9;
        o.rotation.x = t * 3;
      } else {
        // 센트리·전차: 기울며 조금 가라앉는다
        const k = Math.min(1, t / 0.5);
        o.rotation.x = 0.4 * k;
        o.position.z = z - 0.12 * k * r * 2;
      }
      const fade = Math.max(0, Math.min(1, (WRECK_MS / 1000 - t) / 0.5));
      materials.forEach((m) => (m.opacity = fade));
    }),
  );

  return <primitive object={mount} />;
}

const MAX_SPARKS = 240;
const MAX_DEBRIS = 96;
const MAX_SMOKE = 32;

/** 부드러운 원 (연기). 32×32 알파 */
function softCircle(): THREE.DataTexture {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y += 1)
    for (let x = 0; x < n; x += 1) {
      const d = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2);
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * Math.max(0, 1 - d) ** 1.6);
    }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

/** 스파크·파편·연기를 미리 만든 묶음(인스턴스)에 매 프레임 채운다. 새 객체를 만들지 않는다 */
function Particles({ ctx, bursts }: { ctx: LayerContext; bursts: React.RefObject<Burst[]> }) {
  const res = useMemo(() => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const sparks = new THREE.InstancedMesh(
      box,
      new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
      MAX_SPARKS,
    );
    const debris = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: 0x2c2f31, metalness: 0.6, roughness: 0.5 }), MAX_DEBRIS);
    sparks.frustumCulled = debris.frustumCulled = false;
    sparks.count = debris.count = 0;
    const tex = softCircle();
    const smoke = Array.from({ length: MAX_SMOKE }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0x7d8185, transparent: true, depthWrite: false }));
      s.visible = false;
      return s;
    });
    return {
      box,
      sparks,
      debris,
      smoke,
      tex,
      m: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      e: new THREE.Euler(),
      p: new THREE.Vector3(),
      s: new THREE.Vector3(),
      c: new THREE.Color(),
    };
  }, []);
  useEffect(
    () => () => {
      res.box.dispose();
      (res.sparks.material as THREE.Material).dispose();
      (res.debris.material as THREE.Material).dispose();
      res.smoke.forEach((s) => s.material.dispose());
      res.tex.dispose();
    },
    [res],
  );

  useFrame(() =>
    ctx.guard(() => {
      const now = ctx.clock();
      let ns = 0;
      let nd = 0;
      let nk = 0;
      for (const b of bursts.current ?? []) {
        const elapsed = now - b.at;
        for (const p of b.particles) {
          const f = particleAt(p, elapsed);
          if (!f) continue;
          res.p.set(b.origin[0] + f.position[0], b.origin[1] + f.position[1], b.origin[2] + f.position[2]);
          if (p.kind === 'spark' && ns < MAX_SPARKS) {
            res.m.compose(res.p, res.q.identity(), res.s.setScalar(f.scale));
            res.sparks.setMatrixAt(ns, res.m);
            // 더하기 섞기라 색을 어둡게 하면 옅어진다
            res.sparks.setColorAt(ns, res.c.setRGB(1, 0.78, 0.35).multiplyScalar(f.opacity));
            ns += 1;
          } else if (p.kind === 'debris' && nd < MAX_DEBRIS) {
            res.q.setFromEuler(res.e.set(f.rotation, f.rotation * 0.7, f.rotation * 0.3));
            res.m.compose(res.p, res.q, res.s.setScalar(f.scale * f.opacity));
            res.debris.setMatrixAt(nd, res.m);
            nd += 1;
          } else if (p.kind === 'smoke' && nk < MAX_SMOKE) {
            const s = res.smoke[nk];
            s.visible = true;
            s.position.copy(res.p);
            s.scale.set(f.scale, f.scale, 1);
            s.material.opacity = f.opacity;
            s.material.rotation = f.rotation;
            nk += 1;
          }
        }
      }
      res.sparks.count = ns;
      res.debris.count = nd;
      // 없을 때는 그리기 호출도 안 나가게
      res.sparks.visible = ns > 0;
      res.debris.visible = nd > 0;
      res.sparks.instanceMatrix.needsUpdate = true;
      if (res.sparks.instanceColor) res.sparks.instanceColor.needsUpdate = true;
      res.debris.instanceMatrix.needsUpdate = true;
      for (let i = nk; i < MAX_SMOKE; i += 1) res.smoke[i].visible = false;
    }),
  );

  return (
    <>
      <primitive object={res.sparks} />
      <primitive object={res.debris} />
      {res.smoke.map((s, i) => (
        <primitive key={i} object={s} />
      ))}
    </>
  );
}
