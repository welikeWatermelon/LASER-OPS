import type { CameraPose, Vec3 } from './types';

const MIN_TURN_DEG = 30;
const MAX_TURN_DEG = 75;

/** 카메라가 보는 수평 방향 (라디안). 앞(-z)이 0, 오른쪽(+x)이 양수 */
export function yawOf(pose: CameraPose): number {
  return Math.atan2(pose.forward[0], -pose.forward[2]);
}

/** 이전 방향에서 좌우 30~75도 돌아간 방향. 바로 옆이나 등 뒤에는 나오지 않는다 */
export function nextSpawnYaw(previousYaw: number, random: () => number = Math.random): number {
  const side = random() < 0.5 ? -1 : 1;
  const turnDeg = MIN_TURN_DEG + random() * (MAX_TURN_DEG - MIN_TURN_DEG);
  return previousYaw + (side * turnDeg * Math.PI) / 180;
}

/**
 * 카메라에서 yaw 방향으로 distanceM 떨어진, 카메라와 같은 높이의 점.
 * 바닥을 비추던 중에 생성돼도 적이 바닥 아래로 들어가지 않게 수평으로만 민다.
 */
export function spawnPosition(from: Vec3, yaw: number, distanceM: number): Vec3 {
  return [from[0] + Math.sin(yaw) * distanceM, from[1], from[2] - Math.cos(yaw) * distanceM];
}
