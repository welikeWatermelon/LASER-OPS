import { DeviceMotion } from 'expo-sensors';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, type PanResponderInstance } from 'react-native';

import { directionOf, forwardFromEuler } from '@/game/lookSpace';
import type { Vec3 } from '@/game/types';

/** 손떨림을 줄이는 정도 (0~1, 클수록 새 값을 빨리 따라감) */
const SMOOTHING = 0.35;
/** 자이로가 없을 때 화면을 끌어서 둘러볼 때의 감도 (px당 라디안) */
const DRAG_RAD_PER_PX = 0.005;

export type LookSource = 'checking' | 'motion' | 'drag';

/**
 * 폰이 보는 방향(세계 좌표 단위 벡터)을 ref로 준다. 매 프레임 읽기 위해 state가 아니라 ref다.
 * - 기본: 자이로(DeviceMotion rotation)
 * - 자이로가 없으면(시뮬레이터 등): 화면을 끌어서 둘러보기
 */
export function useLook(): { forward: React.RefObject<Vec3>; source: LookSource; dragHandlers: PanResponderInstance['panHandlers'] } {
  const forward = useRef<Vec3>([0, 1, 0]);
  const [source, setSource] = useState<LookSource>('checking');
  const drag = useRef({ heading: 0, pitch: 0, startHeading: 0, startPitch: 0 });

  useEffect(() => {
    let cancelled = false;
    let subscription: { remove(): void } | null = null;
    void (async () => {
      const available = await DeviceMotion.isAvailableAsync().catch(() => false);
      if (cancelled) return;
      if (!available) {
        setSource('drag');
        return;
      }
      setSource('motion');
      DeviceMotion.setUpdateInterval(16);
      subscription = DeviceMotion.addListener(({ rotation }) => {
        if (!rotation) return;
        const next = forwardFromEuler(rotation.alpha, rotation.beta, rotation.gamma);
        const prev = forward.current;
        const mixed: Vec3 = [
          prev[0] + (next[0] - prev[0]) * SMOOTHING,
          prev[1] + (next[1] - prev[1]) * SMOOTHING,
          prev[2] + (next[2] - prev[2]) * SMOOTHING,
        ];
        const n = Math.hypot(...mixed) || 1;
        forward.current = [mixed[0] / n, mixed[1] / n, mixed[2] / n];
      });
    })();
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, []);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => source === 'drag',
        onMoveShouldSetPanResponder: () => source === 'drag',
        onPanResponderGrant: () => {
          drag.current.startHeading = drag.current.heading;
          drag.current.startPitch = drag.current.pitch;
        },
        onPanResponderMove: (_, g) => {
          const d = drag.current;
          // 끄는 방향으로 시야가 따라가게 (손가락을 왼쪽으로 = 오른쪽을 봄)
          d.heading = d.startHeading - g.dx * DRAG_RAD_PER_PX;
          d.pitch = Math.max(-1.2, Math.min(1.2, d.startPitch + g.dy * DRAG_RAD_PER_PX));
          forward.current = directionOf(d.heading, d.pitch);
        },
      }),
    [source],
  );

  return { forward, source, dragHandlers: responder.panHandlers };
}
