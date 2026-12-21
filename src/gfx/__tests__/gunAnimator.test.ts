import { type GunAnimInput, GunAnimator } from '../gunAnimator';

const DUR = { Idle: 2000, Fire: 150, FireEmpty: 200, Reload: 1600, ReloadEmpty: 2100, AimIn: 200, AimOut: 200 };
const base: GunAnimInput = { now: 0, ammo: 17, reloadingUntil: null, lastFiredAt: null, shotIntervalMs: 150, aiming: false };

describe('1인칭 총 애니메이션 (GFX-02)', () => {
  test('처음은 Idle 반복', () => {
    const a = new GunAnimator(DUR);
    expect(a.update(base)).toMatchObject({ clip: 'Idle', loop: true, aimHold: false });
  });

  test('발사 → Fire, 끝나면 Idle. 연사가 클립보다 빠르면 빨리 돌린다', () => {
    const a = new GunAnimator(DUR);
    expect(a.update({ ...base, now: 100, ammo: 16, lastFiredAt: 100 })).toMatchObject({ clip: 'Fire', startedAt: 100, timeScale: 1 });
    expect(a.update({ ...base, now: 200, ammo: 16, lastFiredAt: 100 }).clip).toBe('Fire');
    expect(a.update({ ...base, now: 260, ammo: 16, lastFiredAt: 100 }).clip).toBe('Idle');
    expect(a.update({ ...base, now: 300, ammo: 15, lastFiredAt: 300, shotIntervalMs: 100 }).timeScale).toBeCloseTo(1.5);
  });

  test('같은 클립을 다시 틀면 key가 바뀐다 (연사)', () => {
    const a = new GunAnimator(DUR);
    const k1 = a.update({ ...base, now: 0, ammo: 16, lastFiredAt: 0 }).key;
    const k2 = a.update({ ...base, now: 150, ammo: 15, lastFiredAt: 150 }).key;
    expect(k2).not.toBe(k1);
  });

  test('마지막 한 발 → FireEmpty, 끝나면 ReloadEmpty를 남은 장전 시간에 맞춰', () => {
    const a = new GunAnimator(DUR);
    const until = 1000 + 2000;
    expect(a.update({ ...base, now: 1000, ammo: 0, lastFiredAt: 1000, reloadingUntil: until }).clip).toBe('FireEmpty');
    expect(a.update({ ...base, now: 1100, ammo: 0, lastFiredAt: 1000, reloadingUntil: until }).clip).toBe('FireEmpty');
    const r = a.update({ ...base, now: 1200, ammo: 0, lastFiredAt: 1000, reloadingUntil: until });
    expect(r).toMatchObject({ clip: 'ReloadEmpty', startedAt: 1200 });
    // 2100ms 클립을 남은 1800ms에 끝나게
    expect(r.timeScale).toBeCloseTo(2100 / 1800);
  });

  test('탄이 남은 수동 장전 → Reload, 무기 장전 시간(1.5초)에 맞춘 속도', () => {
    const a = new GunAnimator(DUR);
    const r = a.update({ ...base, now: 500, ammo: 9, reloadingUntil: 2000 });
    expect(r).toMatchObject({ clip: 'Reload', aimHold: false });
    expect(r.timeScale).toBeCloseTo(1600 / 1500);
    // 장전 중엔 그대로
    expect(a.update({ ...base, now: 1500, ammo: 9, reloadingUntil: 2000 }).key).toBe(r.key);
    // 끝나면 Idle
    expect(a.update({ ...base, now: 2001, ammo: 17, reloadingUntil: null }).clip).toBe('Idle');
  });

  test('정조준: AimIn → (끝나면) 정조준 자세 Idle, 그 상태에서 쏘면 Fire도 정조준 자세. 풀면 AimOut', () => {
    const a = new GunAnimator(DUR);
    expect(a.update({ ...base, now: 0, aiming: true })).toMatchObject({ clip: 'AimIn', aimHold: false });
    expect(a.update({ ...base, now: 250, aiming: true })).toMatchObject({ clip: 'Idle', aimHold: true });
    expect(a.update({ ...base, now: 300, aiming: true, ammo: 16, lastFiredAt: 300 })).toMatchObject({ clip: 'Fire', aimHold: true });
    expect(a.update({ ...base, now: 500, aiming: false, ammo: 16, lastFiredAt: 300 })).toMatchObject({ clip: 'AimOut', aimHold: false });
    expect(a.update({ ...base, now: 800, aiming: false, ammo: 16, lastFiredAt: 300 })).toMatchObject({ clip: 'Idle', aimHold: false });
  });

  test('에셋에 없는 클립은 Idle로 대신한다', () => {
    const a = new GunAnimator({ Idle: 1000, Fire: 150 });
    expect(a.update({ ...base, now: 0, ammo: 0, lastFiredAt: 0 }).clip).toBe('Idle');
  });

  test('Reload 클립이 없는 모델이면 장전 동안 Idle을 한 번만 튼다 (매 프레임 다시 시작하지 않음)', () => {
    const { Reload: _r, ReloadEmpty: _e, ...noReload } = DUR;
    const a = new GunAnimator(noReload);
    const k = a.update({ ...base, now: 500, ammo: 9, reloadingUntil: 2000 });
    expect(k.clip).toBe('Idle');
    expect(a.update({ ...base, now: 516, ammo: 9, reloadingUntil: 2000 }).key).toBe(k.key);
    expect(a.update({ ...base, now: 900, ammo: 9, reloadingUntil: 2000 }).key).toBe(k.key);
  });

  test('모델이 늦게 읽혀도 예전 발사로 Fire를 틀지 않는다', () => {
    const a = new GunAnimator(DUR, 10_000, 3_000);
    expect(a.update({ ...base, now: 10_000, ammo: 12, lastFiredAt: 3_000 }).clip).toBe('Idle');
    expect(a.update({ ...base, now: 10_100, ammo: 11, lastFiredAt: 10_100 }).clip).toBe('Fire');
  });

  test('AimIn 도중에 떼면 AimOut은 그만큼 간 자리에서 시작한다', () => {
    const a = new GunAnimator(DUR);
    expect(a.update({ ...base, now: 1000, aiming: true })).toMatchObject({ clip: 'AimIn', startedAt: 1000 });
    // 200ms 중 50ms(1/4) 진행 → AimOut은 3/4 지점(150ms 진행한 것처럼)에서
    expect(a.update({ ...base, now: 1050, aiming: false })).toMatchObject({ clip: 'AimOut', startedAt: 900 });
    expect(a.update({ ...base, now: 1100, aiming: false }).clip).toBe('Idle');
  });

  test('장전 중에 정조준을 켜도 장전 클립은 끊기지 않고, 끝나면 정조준 자세로', () => {
    const a = new GunAnimator(DUR);
    const r = a.update({ ...base, now: 500, ammo: 9, reloadingUntil: 2000 });
    expect(a.update({ ...base, now: 800, ammo: 9, reloadingUntil: 2000, aiming: true }).key).toBe(r.key);
    expect(a.update({ ...base, now: 2001, ammo: 17, reloadingUntil: 2000, aiming: true })).toMatchObject({ clip: 'Idle', aimHold: true });
  });
});

