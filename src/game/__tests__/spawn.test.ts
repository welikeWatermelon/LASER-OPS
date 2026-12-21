import { measure } from '../aim';
import { nextSpawnYaw, spawnPosition, yawOf } from '../spawn';
import type { CameraPose } from '../types';

test('보는 방향 정면 3m, 카메라 높이에 생성한다', () => {
  const pose: CameraPose = { position: [1, 1.5, 2], forward: [1, 0, 0] };
  const measured = measure(pose, spawnPosition(pose.position, yawOf(pose), 3));
  expect(measured.angleDeg).toBeCloseTo(0);
  expect(measured.distanceM).toBeCloseTo(3);
});

test('바닥을 보고 있어도 카메라 높이에 생성한다', () => {
  const pose: CameraPose = { position: [0, 1.5, 0], forward: [0, -0.8, -0.6] };
  const [x, y, z] = spawnPosition(pose.position, yawOf(pose), 3);
  expect(x).toBeCloseTo(0);
  expect(y).toBe(1.5);
  expect(z).toBeCloseTo(-3);
});

test.each([0, 0.49, 0.5, 0.99])('다음 방향은 이전과 30~75도 다르다 (random=%d)', (value) => {
  const turnDeg = (Math.abs(nextSpawnYaw(1, () => value) - 1) * 180) / Math.PI;
  expect(turnDeg).toBeGreaterThanOrEqual(29.999);
  expect(turnDeg).toBeLessThanOrEqual(75);
});
