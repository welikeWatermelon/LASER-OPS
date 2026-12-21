import { armorPlatesLeft, clipFor, HIT_REACT_MS, sentryTurretYaw, yawToFace } from '../enemyRig';
import { burstLifeMs, hitBurst, killBurst, particleAt } from '../wreckFx';

const pose = (p: Partial<Parameters<typeof clipFor>[1]> = {}) => ({ moving: false, attacking: false, hitAt: null, diedAt: null, now: 10_000, ...p });

describe('클립 고르기', () => {
  test('클립이 없는 드론·센트리·전차는 null', () => {
    expect(clipFor('DRONE', pose())).toBeNull();
    expect(clipFor('RANGED', pose())).toBeNull();
    expect(clipFor('TANK', pose())).toBeNull();
  });
  test('로봇견: 달림 → 공격 → 맞음 → 쓰러짐 순으로 앞선다', () => {
    expect(clipFor('CHARGER', pose({ moving: true }))).toEqual({ clip: 'Run', loop: true, timeScale: 1 });
    expect(clipFor('CHARGER', pose({ attacking: true }))!.clip).toBe('Attack');
    expect(clipFor('CHARGER', pose({ attacking: true, hitAt: 9_900 }))!.clip).toBe('Hit');
    expect(clipFor('CHARGER', pose({ hitAt: 10_000 - HIT_REACT_MS }))!.clip).toBe('Run');
    expect(clipFor('CHARGER', pose({ hitAt: 9_950, diedAt: 9_990 }))).toEqual({ clip: 'Death', loop: false, timeScale: 1 });
  });
  test('메크: 멈추면 Idle, 다가오면 Walk', () => {
    expect(clipFor('BOSS', pose())!.clip).toBe('Idle');
    expect(clipFor('BOSS', pose({ moving: true }))!.clip).toBe('Walk');
  });
});

test('전차 장갑판: HP 25% 줄 때마다 하나씩', () => {
  expect([400, 301, 300, 200, 199, 100, 1, 0].map((hp) => armorPlatesLeft(hp, 400))).toEqual([4, 4, 3, 2, 2, 1, 1, 0]);
  // 0.1 단위 HP에서 부동소수점 오차로 하나 덜 떨어지지 않게
  expect(armorPlatesLeft(0.75 * 0.3, 0.3)).toBe(3);
});

test('센트리: 경고 중엔 플레이어를 정면으로', () => {
  expect(sentryTurretYaw(12_345, true, 1)).toBe(0);
  expect(Math.abs(sentryTurretYaw(12_345, false, 1))).toBeLessThanOrEqual(0.45);
});

test('모델 앞(-Z를 세운 뒤 세계 +y)이 플레이어(원점)를 본다', () => {
  for (const p of [
    [0, 5, 0],
    [3, -4, 0],
    [-2, 1, 0.5],
  ] as const) {
    const t = yawToFace([...p]);
    // 세계 +y를 z축으로 t만큼 돌린 방향
    const front = [-Math.sin(t), Math.cos(t)];
    const n = Math.hypot(p[0], p[1]);
    expect(front[0]).toBeCloseTo(-p[0] / n, 6);
    expect(front[1]).toBeCloseTo(-p[1] / n, 6);
  }
});

describe('파괴 입자', () => {
  test('같은 seed면 같은 모양, 보스는 더 크게', () => {
    expect(killBurst('DRONE', 7)).toEqual(killBurst('DRONE', 7));
    expect(killBurst('BOSS', 7).length).toBeGreaterThan(killBurst('DRONE', 7).length);
    const kinds = new Set(killBurst('TANK', 3).map((p) => p.kind));
    expect([...kinds].sort()).toEqual(['debris', 'smoke', 'spark']);
  });
  test('스파크·파편은 떨어지고 연기는 떠오르며 옅어진다, 수명이 끝나면 null', () => {
    const ps = killBurst('RANGED', 11);
    const debris = ps.find((p) => p.kind === 'debris')!;
    const smoke = ps.find((p) => p.kind === 'smoke')!;
    expect(particleAt(debris, debris.lifeMs - 1)!.position[2]).toBeLessThan(particleAt(debris, 100)!.position[2]);
    expect(particleAt(smoke, 800)!.position[2]).toBeGreaterThan(0);
    expect(particleAt(smoke, 800)!.opacity).toBeLessThan(particleAt(smoke, 100)!.opacity);
    expect(particleAt(smoke, smoke.lifeMs)).toBeNull();
    expect(burstLifeMs(ps)).toBeLessThanOrEqual(1700);
    expect(hitBurst(1).every((p) => p.kind === 'spark' && p.lifeMs <= 300)).toBe(true);
  });
});
