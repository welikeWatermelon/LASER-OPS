import { COUNTDOWN_MS, killPoints, pickRankingEnemy, STUN_GRACE_MS, STUN_MS, TIME_LIMIT_MS, TimeAttackRun, timeAttackScore } from '../timeAttack';
import type { EnemyStats } from '../types';

const ENEMIES: EnemyStats[] = [
  { code: 'DUMMY', name: '드론', hp: 100, radiusM: 0.3 },
  { code: 'TANK', name: '탱커', hp: 300, radiusM: 0.5, points: 300 },
];

describe('점수 계산 (서버 TimeAttack.kt와 같은 값)', () => {
  test('콤보 - 3초 안에 이어 잡으면 10%씩, 최대 2배', () => {
    const chain = Array.from({ length: 15 }, (_, i) => ({ atMs: 1_000 + i * 1_000, enemyCode: 'DUMMY' }));
    const expected = Array.from({ length: 11 }, (_, i) => 100 + 10 * i).reduce((a, b) => a + b, 0) + 4 * 200;
    expect(timeAttackScore(chain, ENEMIES)).toBe(expected);
  });

  test('정확히 3초는 이어지고 넘으면 끊긴다, points 없으면 100', () => {
    const kills = [
      { atMs: 0, enemyCode: 'DUMMY' },
      { atMs: 3_000, enemyCode: 'DUMMY' },
      { atMs: 6_001, enemyCode: 'TANK' },
    ];
    expect(timeAttackScore(kills, ENEMIES)).toBe(100 + 110 + 300);
    expect(timeAttackScore([{ atMs: 0, enemyCode: 'GHOST' }], ENEMIES)).toBeNull();
    expect(killPoints(333, 2)).toBe(366);
  });
});

describe('랭킹 적 고르기', () => {
  test('rankingWeight 비율로, 0은 안 나온다, 없으면 1', () => {
    const enemies: EnemyStats[] = [
      { code: 'A', name: 'a', hp: 1, radiusM: 1, rankingWeight: 3 },
      { code: 'BOSS', name: 'b', hp: 1, radiusM: 1, rankingWeight: 0 },
      { code: 'C', name: 'c', hp: 1, radiusM: 1 },
    ];
    expect(pickRankingEnemy(enemies, 0)).toBe('A');
    expect(pickRankingEnemy(enemies, 0.74)).toBe('A');
    expect(pickRankingEnemy(enemies, 0.75)).toBe('C');
    expect(pickRankingEnemy(enemies, 0.9999)).toBe('C');
  });
});

describe('TimeAttackRun', () => {
  const start = 1_000_000;
  const make = () => new TimeAttackRun(3, 'BASIC', ENEMIES, start);

  test('카운트다운 3초 → 60초 → 끝, 끝나야 기록이 나온다', () => {
    const run = make();
    run.tick(start + 1);
    expect(run.current.status).toBe('COUNTDOWN');
    expect(run.canFire(start + 1)).toBe(false);
    run.tick(start + COUNTDOWN_MS);
    expect(run.current.status).toBe('PLAYING');
    expect(run.result('r')).toBeNull();
    run.tick(start + COUNTDOWN_MS + TIME_LIMIT_MS);
    expect(run.current.status).toBe('ENDED');
    expect(run.result('r')).toEqual({ runId: 'r', configVersion: 3, weaponCode: 'BASIC', score: 0, shots: 0, hits: 0, kills: [] });
  });

  test('처치 시각은 카운트다운 끝부터 ms, 점수·콤보·명중을 센다', () => {
    const run = make();
    const t0 = start + COUNTDOWN_MS;
    run.tick(t0);
    run.fired('s1');
    run.hit('s2', true, t0 + 2_000, 'DUMMY');
    run.hit('s2', true, t0 + 2_000, 'DUMMY'); // 같은 발사는 한 번만
    run.hit('s3', false, t0 + 3_000, 'TANK');
    run.hit('s4', true, t0 + 4_500, 'TANK');
    expect(run.current).toMatchObject({ shots: 4, hits: 3, kills: 2, combo: 2, bestCombo: 2, score: 100 + 330 });
    run.tick(t0 + 4_500 + 3_001);
    expect(run.current.combo).toBe(0);
    run.tick(t0 + TIME_LIMIT_MS);
    expect(run.result('r')?.kills).toEqual([
      { atMs: 2_000, enemyCode: 'DUMMY' },
      { atMs: 4_500, enemyCode: 'TANK' },
    ]);
  });

  test('맞으면 1초 경직, 시간이 지나면 다시 쏠 수 있다', () => {
    const run = make();
    const t0 = start + COUNTDOWN_MS;
    run.tick(t0);
    run.damaged(10, t0 + 100);
    expect(run.canFire(t0 + 100 + STUN_MS - 1)).toBe(false);
    expect(run.canFire(t0 + 100 + STUN_MS)).toBe(true);
  });

  test('경직 중이나 풀린 직후 0.5초 안에 맞으면 경직이 늘어나지 않는다', () => {
    const run = make();
    const t0 = start + COUNTDOWN_MS;
    run.tick(t0);
    run.damaged(10, t0);
    run.damaged(10, t0 + 900); // 경직 중
    expect(run.current.stunnedUntil).toBe(t0 + STUN_MS);
    run.damaged(10, t0 + STUN_MS + STUN_GRACE_MS - 1); // 풀린 직후
    expect(run.canFire(t0 + STUN_MS + STUN_GRACE_MS - 1)).toBe(true);
    run.damaged(10, t0 + STUN_MS + STUN_GRACE_MS);
    expect(run.canFire(t0 + STUN_MS + STUN_GRACE_MS)).toBe(false);
  });

  test('정확히 3초 뒤 처치도 콤보가 이어지고 화면 콤보도 같다', () => {
    const run = make();
    const t0 = start + COUNTDOWN_MS;
    run.tick(t0);
    run.hit('a', true, t0 + 4_000, 'DUMMY');
    run.tick(t0 + 5_000);
    run.hit('b', true, t0 + 5_000, 'DUMMY');
    run.tick(t0 + 8_000);
    run.hit('c', true, t0 + 8_000, 'DUMMY');
    expect(run.current).toMatchObject({ combo: 3, bestCombo: 3, score: 100 + 110 + 120 });
    run.tick(t0 + 11_001);
    expect(run.current.combo).toBe(0);
  });

  test('소수 ms 시계여도 처치 시각은 올림 (실제보다 이르게 기록되지 않음)', () => {
    const run = make();
    const t0 = start + COUNTDOWN_MS;
    run.tick(t0);
    run.hit('a', true, t0 + 200.2, 'DUMMY');
    run.tick(t0 + TIME_LIMIT_MS);
    expect(run.result('r')?.kills[0].atMs).toBe(201);
  });

  test('그만두면 기록을 내지 않는다', () => {
    const run = make();
    run.tick(start + COUNTDOWN_MS);
    run.quit(start + COUNTDOWN_MS + 10);
    expect(run.current.status).toBe('ENDED');
    expect(run.abandoned).toBe(true);
    expect(run.result('r')).toBeNull();
  });

  test('시간이 끝난 뒤의 명중은 세지 않는다', () => {
    const run = make();
    run.tick(start + COUNTDOWN_MS);
    run.hit('late', true, start + COUNTDOWN_MS + TIME_LIMIT_MS + 1, 'DUMMY');
    expect(run.current.kills).toBe(0);
  });
});
