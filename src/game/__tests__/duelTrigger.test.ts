import { DuelTrigger } from '../duelTrigger';

const weapon = { damage: 40, rpm: 600, magazineSize: 3, reloadMs: 1500 };

describe('DuelTrigger', () => {
  it('연사 간격(60000/rpm)보다 빨리 당기면 안 나간다', () => {
    const t = new DuelTrigger(weapon);
    expect(t.pull(0)).toBe(true);
    expect(t.pull(50)).toBe(false);
    expect(t.pull(100)).toBe(true);
    expect(t.read(100).ammo).toBe(1);
  });

  it('탄창을 다 쓰면 장전이 끝날 때까지 못 쏘고, 끝나면 다시 가득', () => {
    const t = new DuelTrigger(weapon);
    t.pull(0);
    t.pull(100);
    t.pull(200);
    expect(t.read(200)).toEqual({ ammo: 0, reloadingUntil: 1700, lastFiredAt: 200 });
    expect(t.pull(1000)).toBe(false);
    expect(t.pull(1700)).toBe(true);
    expect(t.read(1700).ammo).toBe(2);
  });

  it('수동 장전은 탄창이 덜 찼을 때만, 새 판이면 가득 채운다', () => {
    const t = new DuelTrigger(weapon);
    expect(t.reload(0)).toBe(false);
    t.pull(0);
    expect(t.reload(10)).toBe(true);
    expect(t.canFire(500)).toBe(false);
    expect(t.read(1510).ammo).toBe(3);
    t.pull(2000);
    t.reset();
    expect(t.read(2000)).toEqual({ ammo: 3, reloadingUntil: null, lastFiredAt: null });
  });
});
