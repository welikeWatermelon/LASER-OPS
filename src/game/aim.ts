import type { ShotMeasurement } from '../net/protocol';
import type { CameraPose, Target, Vec3 } from './types';

const RAD_TO_DEG = 180 / Math.PI;

export type Aim = {
  measurement: ShotMeasurement;
  targetId?: string;
};

/** 조준 방향과 대상 중심 사이의 각도·거리 */
export function measure(pose: CameraPose, center: Vec3): { angleDeg: number; distanceM: number } {
  const dx = center[0] - pose.position[0];
  const dy = center[1] - pose.position[1];
  const dz = center[2] - pose.position[2];
  const distanceM = Math.hypot(dx, dy, dz);
  const forwardLength = Math.hypot(...pose.forward);
  // 방향을 모르면 어떤 대상도 맞히지 못한다
  if (forwardLength === 0) return { angleDeg: 180, distanceM };
  if (distanceM === 0) return { angleDeg: 0, distanceM };
  const dot = dx * pose.forward[0] + dy * pose.forward[1] + dz * pose.forward[2];
  // 부동소수점 오차로 1을 살짝 넘으면 acos가 NaN이 된다
  const cos = Math.min(1, Math.max(-1, dot / (distanceM * forwardLength)));
  return { angleDeg: Math.acos(cos) * RAD_TO_DEG, distanceM };
}

/** 각도 판정: angle <= atan(radius / distance) */
export function isWithinHitCone(angleDeg: number, distanceM: number, radius: number): boolean {
  return angleDeg <= Math.atan2(radius, distanceM) * RAD_TO_DEG;
}

/**
 * 싱글의 측정값을 만든다. 명중 범위에 든 대상 중 가장 가까운 것을 고르고,
 * 없으면 각도가 가장 작은 대상의 측정값을 담는다 (빗나감 표시용).
 * 대상이 하나도 없으면 null.
 */
export function aimAtTargets(pose: CameraPose, targets: readonly Target[]): Aim | null {
  const candidates = targets.map((target) => {
    const measured = measure(pose, target.position);
    return {
      target,
      ...measured,
      inCone: isWithinHitCone(measured.angleDeg, measured.distanceM, target.radius),
    };
  });
  candidates.sort((a, b) => {
    if (a.inCone !== b.inCone) return a.inCone ? -1 : 1;
    return a.inCone ? a.distanceM - b.distanceM : a.angleDeg - b.angleDeg;
  });
  const best = candidates[0];
  if (!best) return null;
  return {
    targetId: best.target.id,
    measurement: { angleDeg: best.angleDeg, distanceM: best.distanceM, personDetected: false },
  };
}
