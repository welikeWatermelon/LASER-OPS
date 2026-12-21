import { Canvas, createPortal, useFrame, useThree } from '@react-three/fiber/native';
import { Component, memo, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, StyleSheet, Text, View } from 'react-native';
import * as THREE from 'three';

import type { BattleDirector } from '@/game/battleDirector';
import type { GameCore } from '@/game/gameCore';
import type { Vec3 } from '@/game/types';

import { EnemyLayer, type LayerContext } from './EnemyLayer';
import { GunModel } from './GunViewmodel';
import { aimWorldCamera } from './modelUtils';
import { installTextDecoder } from './textDecoder';

installTextDecoder();

/**
 * 전투 3D 한 장 (dev/orders/002 GFX-01~03). GL 화면 하나에 두 번 그린다:
 * 1) 적 세계: 카메라를 폰 방향(forward)에 맞춰 적 5종·잔해·파편 (2D 표시와 같은 시야각)
 * 2) 1인칭 총: 따로 둔 장면·카메라로 깊이를 지우고 맨 위에
 * GL을 하나만 쓰는 건 카메라 화면·HUD와 같이 돌 때 무겁지 않게 하려는 것.
 * 실패하면 onStatus('failed') → HUD가 2D 적·2D 총으로 그린다.
 */
export type Gfx3DStatus = 'loading' | 'ready' | 'failed';

type Props = {
  core: GameCore;
  director: BattleDirector;
  clock: () => number;
  forward: React.RefObject<Vec3>;
  /** 화면 가로 시야각 (2D 표시와 같아야 3D 적과 조준점·HP 막대가 맞는다) */
  hfovDeg: number;
  aiming: boolean;
  onStatus: (status: Gfx3DStatus) => void;
  /** 초당 프레임 (1초마다). 개발 확인용 */
  onFps?: (fps: number) => void;
};

export function Battle3D(props: Props) {
  const [status, setStatus] = useState<Gfx3DStatus>('loading');
  const onStatus = useRef(props.onStatus);
  onStatus.current = props.onStatus;
  const onFps = useRef(props.onFps);
  onFps.current = props.onFps;
  const set = useCallback((s: Gfx3DStatus) => {
    setStatus((prev) => (prev === 'failed' ? prev : s));
    onStatus.current(s);
  }, []);
  const fail = useCallback(
    (error: unknown) => {
      console.warn('[gfx] 3D를 그리지 못해 2D로 대신해요', error);
      set('failed');
    },
    [set],
  );
  const ready = useCallback(() => set('ready'), [set]);
  const fps = useCallback((v: number) => onFps.current?.(v), []);

  if (status === 'failed') {
    return __DEV__ ? (
      <View pointerEvents="none" style={styles.devNote}>
        <Text style={styles.devNoteText}>3D 실패 → 2D</Text>
      </View>
    ) : null;
  }
  return (
    <GlErrorBoundary onError={fail}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Canvas
          style={StyleSheet.absoluteFill}
          // 안티앨리어싱 끔, 해상도는 2배까지
          gl={{ alpha: true, antialias: false }}
          camera={{ fov: 40, near: 0.05, far: 80, position: [0, 0, 0] }}
          onCreated={({ gl, setDpr }) => {
            setDpr(Math.min(2, PixelRatio.get()));
            gl.setClearColor(0x000000, 0);
          }}
        >
          <Scene
            core={props.core}
            director={props.director}
            clock={props.clock}
            forward={props.forward}
            hfovDeg={props.hfovDeg}
            aiming={props.aiming}
            onReady={ready}
            onFail={fail}
            onFps={fps}
          />
        </Canvas>
      </View>
    </GlErrorBoundary>
  );
}

type SceneProps = Omit<Props, 'onStatus' | 'onFps'> & { onReady: () => void; onFail: (e: unknown) => void; onFps: (fps: number) => void };

// HUD가 30Hz로 다시 그려도 Canvas 안은 aiming이 바뀔 때만 다시 그린다
const Scene = memo(function Scene({ core, director, clock, forward, hfovDeg, aiming, onReady, onFail, onFps }: SceneProps) {
  const { camera, size } = useThree();
  const gunScene = useMemo(() => new THREE.Scene(), []);
  const gunCam = useMemo(() => new THREE.PerspectiveCamera(50, 1, 0.01, 5), []);
  const failed = useRef(false);
  const ctx = useMemo<LayerContext>(
    () => ({
      director,
      clock,
      guard: (fn) => {
        if (failed.current) return;
        try {
          fn();
        } catch (e) {
          failed.current = true;
          onFail(e);
        }
      },
    }),
    [director, clock, onFail],
  );
  const counter = useRef({ frames: 0, since: 0 });

  // 직접 그린다 (우선순위 1 → R3F 기본 그리기 대신). R3F native는 gl.render마다 화면을 넘기므로(endFrameEXP)
  // 첫 장면은 three 원래 render로 그리고, 마지막 장면만 gl.render로 그려 한 번만 넘긴다
  useFrame(({ gl, scene }) => {
    ctx.guard(() => {
      const cam = camera as THREE.PerspectiveCamera;
      aimWorldCamera(cam, forward.current, hfovDeg, size.width, size.height);
      gunCam.aspect = cam.aspect;
      gunCam.updateProjectionMatrix();
    });
    gl.autoClear = false;
    gl.clear();
    THREE.WebGLRenderer.prototype.render.call(gl, scene, camera);
    gl.clearDepth();
    gl.render(gunScene, gunCam);

    const c = counter.current;
    const now = clock();
    c.frames += 1;
    if (c.since === 0) c.since = now;
    if (now - c.since >= 1000) {
      onFps(Math.round((c.frames * 1000) / (now - c.since)));
      c.frames = 0;
      c.since = now;
    }
  }, 1);

  return (
    <>
      <hemisphereLight args={[0xdde4ea, 0x2a2622, 1.1]} position={[0, 0, 1]} />
      <directionalLight position={[2, -3, 6]} intensity={1.4} />
      <Suspense fallback={null}>
        <EnemyLayer ctx={ctx} />
        {createPortal(
          <>
            <ambientLight intensity={0.9} />
            <directionalLight position={[1, 2, 1]} intensity={1.6} />
            <directionalLight position={[-1, 0.5, 0.5]} intensity={0.5} />
            <GunModel core={core} clock={clock} aiming={aiming} onFail={onFail} />
          </>,
          gunScene,
        )}
        <Ready onReady={onReady} />
      </Suspense>
    </>
  );
});

/** 모델을 다 읽은 뒤에만 그려진다 */
function Ready({ onReady }: { onReady: () => void }) {
  useEffect(onReady, [onReady]);
  return null;
}

/** GL을 못 만들거나 모델을 못 읽으면. Canvas 안의 에러도 R3F가 바깥으로 다시 던져 여기서 잡힌다 */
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
