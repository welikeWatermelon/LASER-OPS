import { directionOf, forwardFromEuler, headingOf, pitchOf, project, sideOf, wrapAngle } from '../lookSpace';

const DEG = Math.PI / 180;
const close = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 5));

describe('폰 방향 → 카메라 방향', () => {
  test('바닥에 눕힌 폰의 뒷면 카메라는 아래를 본다', () => {
    close(forwardFromEuler(0, 0, 0), [0, 0, -1]);
  });

  test('세워 든 폰(beta 90°)은 북쪽(+y) 수평을 본다', () => {
    const f = forwardFromEuler(0, 90 * DEG, 0);
    close(f, [0, 1, 0]);
    expect(pitchOf(f)).toBeCloseTo(0, 5);
  });

  test('세운 채 왼쪽으로 90° 돌면(alpha 90°) 서쪽(-x)을 본다', () => {
    close(forwardFromEuler(90 * DEG, 90 * DEG, 0), [-1, 0, 0]);
  });

  test('세운 상태에서 위로 기울이면(beta 120°) 위를 본다', () => {
    expect(pitchOf(forwardFromEuler(0, 120 * DEG, 0))).toBeCloseTo(30 * DEG, 5);
  });

  test('가로로 세워 든 폰(gamma -90°)은 동쪽(+x) 수평을 본다', () => {
    close(forwardFromEuler(0, 0, -90 * DEG), [1, 0, 0]);
  });

  test('수평 각도·위아래 각도는 directionOf와 왕복된다', () => {
    const d = directionOf(40 * DEG, -10 * DEG);
    expect(headingOf(d)).toBeCloseTo(40 * DEG, 5);
    expect(pitchOf(d)).toBeCloseTo(-10 * DEG, 5);
    expect(wrapAngle(350 * DEG)).toBeCloseTo(-10 * DEG, 5);
  });
});

describe('화면 투영', () => {
  const W = 800;
  const H = 400;
  const north = directionOf(0, 0);

  test('정면 점은 화면 가운데', () => {
    const p = project([0, 3, 0], north, W, H);
    expect(p).toMatchObject({ onScreen: true, depth: 3 });
    expect(p.x).toBeCloseTo(W / 2);
    expect(p.y).toBeCloseTo(H / 2);
  });

  test('오른쪽(동쪽)·위쪽 점은 화면 오른쪽 위', () => {
    const p = project([0.5, 3, 0.3], north, W, H);
    expect(p.x).toBeGreaterThan(W / 2);
    expect(p.y).toBeLessThan(H / 2);
  });

  test('시야각 끝(30°)은 화면 가장자리', () => {
    const p = project(directionOf(30 * DEG, 0), north, W, H, 60);
    expect(p.x).toBeCloseTo(W, 3);
  });

  test('뒤쪽 점은 화면 밖, 화살표는 옆을 가리킨다', () => {
    const p = project([1, -3, 0], north, W, H);
    expect(p.onScreen).toBe(false);
    expect(Math.cos(p.edgeAngle)).toBeGreaterThan(0); // 오른쪽
  });

  test('바로 뒤의 적은 위·아래가 아니라 옆을 가리킨다', () => {
    const p = project([0, -3, 0.5], north, W, H);
    expect(p.onScreen).toBe(false);
    expect(Math.abs(Math.sin(p.edgeAngle))).toBeLessThan(1e-6);
  });

  test('가까울수록 1m가 크게 보인다', () => {
    expect(project([0, 2, 0], north, W, H).pxPerMeter).toBeGreaterThan(project([0, 5, 0], north, W, H).pxPerMeter);
  });

  test('바로 아래를 봐도 터지지 않는다', () => {
    expect(() => project([0, 0, -2], [0, 0, -1], W, H)).not.toThrow();
  });
});

describe('어느 쪽에 있나', () => {
  const north = directionOf(0, 0);
  test.each([
    [0, '앞'],
    [25, '앞'],
    [60, '오른쪽'],
    [-60, '왼쪽'],
    [170, '뒤'],
    [-150, '뒤'],
  ])('%s° → %s', (deg, side) => {
    expect(sideOf(directionOf((deg * Math.PI) / 180, 0), north, 60)).toBe(side);
  });
});
