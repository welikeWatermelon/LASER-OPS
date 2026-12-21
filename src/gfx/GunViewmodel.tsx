import { Canvas, useFrame, useLoader } from '@react-three/fiber/native';
import { Component, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, StyleSheet, Text, View } from 'react-native';
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

import type { GameCore } from '@/game/gameCore';

import { GUN_CLIPS, type GunAnimCommand, GunAnimator, type GunClip } from './gunAnimator';
import { aimOffsetOf } from './modelUtils';
import { installTextDecoder } from './textDecoder';

installTextDecoder();

/**
 * 1인칭 총 3D 뷰모델 (dev/orders/002 GFX-01·02).
 * 렌더 방식: expo-gl + three.js(@react-three/fiber/native). Expo Go에 들어 있어 Apple 개발자 계정 없이 돈다.
 * 같은 GLB를 나중에 ViroReact(개발 빌드)에서도 쓸 수 있게 "한 번에 클립 하나"로 튼다 (gunAnimator.ts).
 * 모델 파일만 바꿔 끼우면 된다: assets/models/weapon/pistol.glb (이름·애니메이션 규칙은 budgets.json)
 */
const PISTOL = require('../../assets/models/weapon/pistol.glb');

/** 총구 섬광 시간 (명세: 40ms) */
const MUZZLE_MS = 40;

type Props = {
  core: GameCore;
  clock: () => number;
  aiming: boolean;
  /** 프레임 측정값 (초당 프레임). 개발 확인용 */
  onFps?: (fps: number) => void;
  /** 3D를 못 그릴 때 대신 보여줄 것 (2D 총) */
  fallback: ReactNode;
};

type Status = 'loading' | 'ready' | 'failed';

export function GunViewmodel(props: Props) {
  const [status, setStatus] = useState<Status>('loading');
  const fail = (error: unknown) => {
    console.warn('[gfx] 3D 총을 그리지 못해 2D로 대신해요', error);
    setStatus('failed');
  };
  // 읽는 동안·실패하면 2D 총을 보여준다. 개발 모드에서는 실패를 화면에 적어 놓친 채 지나가지 않게
  const fallback = (
    <>
      {props.fallback}
      {__DEV__ && status === 'failed' && (
        <View pointerEvents="none" style={styles.devNote}>
          <Text style={styles.devNoteText}>3D 총 실패 → 2D</Text>
        </View>
      )}
    </>
  );
  if (status === 'failed') return fallback;
  return (
    <>
      {status === 'loading' && fallback}
      <GlErrorBoundary onError={fail}>
        <GunCanvas {...props} onReady={() => setStatus('ready')} onFail={fail} />
      </GlErrorBoundary>
    </>
  );
}

function GunCanvas(props: Props & { onReady: () => void; onFail: (e: unknown) => void }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Canvas
        style={StyleSheet.absoluteFill}
        // 카메라 화면·HUD와 같이 돌아서 무겁지 않게: 안티앨리어싱 끔, 해상도는 2배까지 (onCreated)
        gl={{ alpha: true, antialias: false }}
        camera={{ fov: 50, near: 0.01, far: 5, position: [0, 0, 0] }}
        onCreated={({ gl, setDpr }) => {
          setDpr(Math.min(2, PixelRatio.get()));
          gl.setClearColor(0x000000, 0);
        }}
      >
        <ambientLight intensity={0.9} />
        <directionalLight position={[1, 2, 1]} intensity={1.6} />
        <directionalLight position={[-1, 0.5, 0.5]} intensity={0.5} />
        <Suspense fallback={null}>
          <GunModel {...props} />
        </Suspense>
      </Canvas>
    </View>
  );
}

function GunModel({ core, clock, aiming, onFps, onReady, onFail }: Props & { onReady: () => void; onFail: (e: unknown) => void }) {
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
  const fps = useRef({ frames: 0, since: 0 });
  const failed = useRef(false);

  useEffect(onReady, [onReady]);

  useEffect(
    () => () => {
      mixer.stopAllAction();
    },
    [mixer],
  );

  useFrame((_, delta) => {
    // useFrame 안의 에러는 에러 경계가 못 잡는다. 한 번 나면 2D로 바꾸고 더 그리지 않는다
    if (failed.current) return;
    try {
      frame(delta);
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

    // 초당 프레임 (1초마다)
    const f = fps.current;
    f.frames += 1;
    if (now - f.since >= 1000) {
      onFps?.(Math.round((f.frames * 1000) / (now - f.since)));
      f.frames = 0;
      f.since = now;
    }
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

/** GL을 못 만들거나 모델을 못 읽으면 2D 총으로 (Expo Go가 아닌 웹 등). Canvas 안의 에러도 R3F가 바깥으로 다시 던져 여기서 잡힌다 */
class GlErrorBoundary extends Component<{ onError: (e: unknown) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const styles = StyleSheet.create({
  devNote: { position: 'absolute', left: 8, bottom: 4, backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 4 },
  devNoteText: { color: '#FFC400', fontSize: 10 },
});
