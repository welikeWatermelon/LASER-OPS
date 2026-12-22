import { useFrame, useLoader } from '@react-three/fiber/native';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

import type { GameCore } from '@/game/gameCore';

import { GUN_CLIPS, type GunAnimCommand, GunAnimator, type GunClip } from './gunAnimator';
import { aimOffsetOf, gameDelta } from './modelUtils';

/**
 * 1인칭 총 3D 뷰모델 (dev/orders/002 GFX-01·02). Canvas·실패 처리는 Battle3D.tsx가 맡고, 여기는 총 장면만 그린다.
 * 렌더 방식: expo-gl + three.js(@react-three/fiber/native). Expo Go에 들어 있어 Apple 개발자 계정 없이 돈다.
 * 같은 GLB를 나중에 ViroReact(개발 빌드)에서도 쓸 수 있게 "한 번에 클립 하나"로 튼다 (gunAnimator.ts).
 * 모델 파일만 바꿔 끼우면 된다: assets/models/weapon/pistol.glb (이름·애니메이션 규칙은 budgets.json)
 */
export const PISTOL = require('../../assets/models/weapon/pistol.glb');

/** 총구 섬광 시간 (명세: 40ms) */
const MUZZLE_MS = 40;

type Props = {
  core: GameCore;
  clock: () => number;
  aiming: boolean;
  /** 프레임 중에 에러가 나면 (useFrame 안의 에러는 에러 경계가 못 잡는다) */
  onFail: (error: unknown) => void;
};

export function GunModel({ core, clock, aiming, onFail }: Props) {
  const gltf = useLoader(GLTFLoader, PISTOL) as GLTF;
  // 스킨(손 뼈대)이 있는 모델은 SkeletonUtils로 복제해야 복제본의 뼈가 움직인다
  const scene = useMemo(() => cloneSkinned(gltf.scene), [gltf]);
  const mixer = useMemo(() => new THREE.AnimationMixer(scene), [scene]);
  const clips = useMemo(() => {
    const byName = new Map<string, THREE.AnimationClip>();
    gltf.animations.forEach((c) => byName.set(c.name, c));
    return byName;
  }, [gltf]);
  const animator = useMemo(() => {
    const durations: Partial<Record<GunClip, number>> = {};
    GUN_CLIPS.forEach((name) => {
      const clip = clips.get(name);
      if (clip) durations[name] = clip.duration * 1000;
    });
    return new GunAnimator(durations, clock(), core.getState().lastFiredAt);
  }, [clips, clock, core]);
  // 정조준 자세: AimIn 클립 끝 프레임에서 모델 맨 위 노드가 움직인 만큼을 코드로 더한다 (클립을 하나만 틀기 때문)
  const aimOffset = useMemo(() => {
    const o = aimOffsetOf(scene, clips.get('AimIn'));
    if (__DEV__ && o.lengthSq() === 0) console.warn('[gfx] AimIn이 맨 위 노드 위치를 움직이지 않아 정조준 자세를 코드로 더할 수 없어요 (모델 규칙: 맨 위 노드 이동)');
    return o;
  }, [scene, clips]);
  const holder = useRef<THREE.Group>(null);
  const flash = useRef<THREE.PointLight>(null);
  const playing = useRef<{ key: number; clip: GunClip | null; action: THREE.AnimationAction | null }>({ key: -1, clip: null, action: null });
  const aimBlend = useRef(0);
  const aimingRef = useRef(aiming);
  aimingRef.current = aiming;
  const failed = useRef(false);

  useEffect(
    () => () => {
      mixer.stopAllAction();
    },
    [mixer],
  );

  // 게임 시계 기준 프레임 간격 (일시정지하면 0 → 총 애니메이션도 멈춘다)
  const tick = useMemo(() => gameDelta(clock), [clock]);

  useFrame(() => {
    // useFrame 안의 에러는 에러 경계가 못 잡는다. 한 번 나면 2D로 바꾸고 더 그리지 않는다
    if (failed.current) return;
    try {
      frame(tick());
    } catch (e) {
      failed.current = true;
      onFail(e);
    }
  });

  function frame(delta: number) {
    const now = clock();
    const state = core.getState();
    const cmd = animator.update({
      now,
      ammo: state.ammo,
      reloadingUntil: state.reloadingUntil,
      lastFiredAt: state.lastFiredAt,
      shotIntervalMs: 60_000 / state.weapon.rpm,
      aiming: aimingRef.current,
    });
    // 새 클립은 apply에서 시각을 맞췄으니 이 프레임엔 더 진행하지 않는다 (한 프레임 앞서가지 않게)
    const started = apply(cmd, now);
    mixer.update(started ? 0 : delta);

    // 정조준 자세 더하기 (부드럽게 0.15초)
    const target = cmd.aimHold ? 1 : 0;
    aimBlend.current += (target - aimBlend.current) * Math.min(1, delta / 0.15);
    if (holder.current) holder.current.position.copy(aimOffset).multiplyScalar(aimBlend.current);
    if (flash.current) flash.current.intensity = state.lastFiredAt !== null && now - state.lastFiredAt < MUZZLE_MS ? 6 : 0;
  }

  /** 새 클립을 틀었으면 true */
  function apply(cmd: GunAnimCommand, now: number): boolean {
    if (playing.current.key === cmd.key) return false;
    // AimIn·AimOut 클립은 자세 이동을 직접 담고 있다. 그 앞뒤에서는 코드로 더하는 정조준 자세를 바로 맞춰야
    // AimIn이 끝나는 순간 허리로 튀었다가 다시 올라오지 않는다
    if (cmd.clip === 'AimIn' || cmd.clip === 'AimOut' || playing.current.clip === 'AimIn') aimBlend.current = cmd.aimHold ? 1 : 0;
    const clip = clips.get(cmd.clip);
    // 한 번에 클립 하나: 이전 클립을 멈추고 새 클립을 처음부터
    playing.current.action?.stop();
    if (!clip) {
      playing.current = { key: cmd.key, clip: cmd.clip, action: null };
      return true;
    }
    const action = mixer.clipAction(clip);
    action.reset();
    action.setLoop(cmd.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    action.clampWhenFinished = !cmd.loop;
    action.timeScale = cmd.timeScale;
    action.play();
    // 시작 시각이 조금 지났으면 그만큼 앞으로 (연사 중 프레임 사이 발사)
    action.time = Math.max(0, ((now - cmd.startedAt) / 1000) * cmd.timeScale);
    playing.current = { key: cmd.key, clip: cmd.clip, action };
    return true;
  }

  return (
    <group ref={holder}>
      <primitive object={scene} />
      {/* 총구 섬광: 총구 앞 점광원 */}
      <pointLight ref={flash} position={[0.11, -0.1, -0.48]} color="#FFD27A" distance={0.6} intensity={0} />
    </group>
  );
}
