import { BattleClock } from '../battleClock';

test('멈춘 동안은 게임 시간이 흐르지 않고, 풀면 멈춘 시각부터 이어진다', () => {
  let t = 1000;
  const c = new BattleClock(() => t);
  expect(c.now()).toBe(1000);
  t = 1500;
  c.pause();
  expect(c.paused).toBe(true);
  t = 9000;
  expect(c.now()).toBe(1500);
  c.resume();
  expect(c.now()).toBe(1500);
  t = 9200;
  expect(c.now()).toBe(1700);
});

test('두 번 멈추거나 두 번 풀어도 한 번으로 친다, 여러 번 멈추면 합친다', () => {
  let t = 0;
  const c = new BattleClock(() => t);
  t = 100;
  c.pause();
  t = 200;
  c.pause();
  t = 300;
  c.resume();
  c.resume();
  expect(c.now()).toBe(100);
  t = 400;
  c.pause();
  t = 1400;
  c.resume();
  t = 1500;
  // 0~100 흐름, 100~300 멈춤, 300~400 흐름, 400~1400 멈춤, 1400~1500 흐름 → 300
  expect(c.now()).toBe(300);
});

test('now는 떼어서 넘겨도 같은 시계를 본다', () => {
  let t = 50;
  const c = new BattleClock(() => t);
  const now = c.now;
  c.pause();
  t = 500;
  expect(now()).toBe(50);
});
