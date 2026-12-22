import { gameDelta } from '../modelUtils';

test('게임 시계로 잰 프레임 간격(초): 처음 0, 멈추면 0, 오래 끊기면 0.25초까지', () => {
  let t = 1000;
  const tick = gameDelta(() => t);
  expect(tick()).toBe(0);
  t = 1016;
  expect(tick()).toBeCloseTo(0.016, 6);
  expect(tick()).toBe(0);
  t = 6016;
  expect(tick()).toBe(0.25);
});
