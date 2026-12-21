import { BattleDirector, ENEMY_SPAWN } from '../battleDirector';
import { DEFAULT_ENEMY_BEHAVIOR } from '../enemyBehavior';
import { GameCore } from '../gameCore';
import { LocalHitAuthority } from '../hitAuthority';
import { headingOf } from '../lookSpace';
import { StoryRun, WAVE_INTRO_MS } from '../storyRun';
import { COUNTDOWN_MS, TimeAttackRun } from '../timeAttack';
import type { StageDef } from '../storyStages';
import type { EnemyStats, Vec3, WeaponStats } from '../types';

const GUN: WeaponStats = { code: 'G', name: '총', damage: 100, rpm: 6000, magazineSize: 30, reloadMs: 1000 };
const DUMMY: EnemyStats = { code: 'DUMMY', name: '훈련용 드론', hp: 100, radiusM: 0.4 };
const STAGE: StageDef = {
  code: '1-1',
  chapter: 1,
  order: 1,
  name: '테스트',
  waves: [{ enemies: [{ code: 'DUMMY', count: 2 }] }],
  stars: { minHpRatio: 0.5, minAccuracy: 0.7 },
};

function setup(kind: 'story' | 'ranking' = 'story') {
  let clock = 0;
  let ids = 0;
  const core = new GameCore(GUN, () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`);
  const authority = new LocalHitAuthority(
    (id) => core.getState().targets.find((t) => t.id === id),
    () => GUN,
  );
  core.connect(authority);
  const run = kind === 'story' ? new StoryRun(STAGE, 2, 'G', 0) : new TimeAttackRun(2, 'G', [DUMMY], 0);
  const director = new BattleDirector(core, authority, run, {
    enemyStats: [DUMMY],
    spawn:
      run instanceof StoryRun
        ? { kind: 'waves', waveSpec: () => run.waveEnemies() }
        : { kind: 'continuous', alive: 3, respawnMs: 500, pickCode: () => 'DUMMY' },
    originHeading: 0,
    random: () => 0.5,
    newId: () => `enemy-${++ids}`,
    now: () => clock,
  });
  const at = (t: number) => {
    clock = t;
    director.tick(t);
  };
  const lookAt = (pos: Vec3): Vec3 => {
    const n = Math.hypot(...pos);
    return [pos[0] / n, pos[1] / n, pos[2] / n];
  };
  return { core, run, director, at, lookAt, setClock: (t: number) => (clock = t) };
}

test('소개 시간이 지나야 적이 나오고, 처음 바라본 방향 좌우로 펼쳐진다', () => {
  const { director, at } = setup();
  at(WAVE_INTRO_MS - 1);
  expect(director.visibleEnemies).toHaveLength(0);
  at(WAVE_INTRO_MS);
  expect(director.visibleEnemies).toHaveLength(2);
  const headings = director.visibleEnemies.map((e) => headingOf(director.positionOf(e)));
  headings.forEach((h) => expect(Math.abs(h)).toBeLessThanOrEqual(((ENEMY_SPAWN.spreadDeg + 30) * Math.PI) / 180));
  expect(headings[0]).toBeLessThan(headings[1]);
});

test('적을 조준해서 쏘면 처치되고, 다 잡으면 스토리가 클리어된다', () => {
  const { director, at, lookAt, run, setClock } = setup();
  at(WAVE_INTRO_MS);
  let t = WAVE_INTRO_MS;
  while (director.visibleEnemies.length > 0) {
    const enemy = director.visibleEnemies[0];
    t += 100;
    setClock(t);
    expect(director.fire(lookAt(director.positionOf(enemy)))).toBe(true);
  }
  expect(run.current).toMatchObject({ status: 'CLEARED', kills: 2, shots: 2 });
});

test('빗나간 발사도 발사 수에 들어간다', () => {
  const { director, at, run } = setup();
  at(WAVE_INTRO_MS);
  director.fire([0, 0, -1]);
  expect(run.current).toMatchObject({ shots: 1, kills: 0 });
});

test('적은 다가와 2m에서 멈추고 주기적으로 공격한다', () => {
  const { director, at, run } = setup();
  at(WAVE_INTRO_MS);
  for (let t = WAVE_INTRO_MS; t <= WAVE_INTRO_MS + 20_000; t += 100) at(t);
  director.visibleEnemies.forEach((e) => expect(e.distance).toBe(DEFAULT_ENEMY_BEHAVIOR.stopDistanceM));
  expect((run as StoryRun).current.hp).toBeLessThan(100);
});

test('HP가 0이 되면 스토리 실패, 그 뒤로는 쏠 수 없다', () => {
  const { director, at, run } = setup();
  at(WAVE_INTRO_MS);
  for (let t = WAVE_INTRO_MS; run.current.status === 'PLAYING' && t < 600_000; t += 100) at(t);
  expect(run.current).toMatchObject({ status: 'FAILED', hp: 0 });
  expect(director.fire([0, 1, 0])).toBe(false);
});

test('랭킹 타임어택: 카운트다운 뒤 3마리, 잡으면 respawnMs(테스트 0.5초) 뒤 하나씩 다시 나오고 처치는 적 코드와 함께 기록된다', () => {
  const { director, at, lookAt, run, setClock } = setup('ranking');
  at(COUNTDOWN_MS - 1);
  expect(director.visibleEnemies).toHaveLength(0);
  at(COUNTDOWN_MS);
  expect(director.visibleEnemies).toHaveLength(3);
  setClock(COUNTDOWN_MS + 100);
  expect(director.fire(lookAt(director.positionOf(director.visibleEnemies[0])))).toBe(true);
  expect(director.visibleEnemies).toHaveLength(2);
  at(COUNTDOWN_MS + 400);
  expect(director.visibleEnemies).toHaveLength(2);
  at(COUNTDOWN_MS + 600);
  expect(director.visibleEnemies).toHaveLength(3);
  expect(run.current).toMatchObject({ kills: 1, score: 100 });
});

test('랭킹 타임어택: 맞으면 경직이라 못 쏘고, HP로 끝나지 않는다', () => {
  const { director, at, run } = setup('ranking');
  const ta = run as TimeAttackRun;
  let blocked = false;
  for (let t = COUNTDOWN_MS; t <= COUNTDOWN_MS + 30_000 && !blocked; t += 100) {
    at(t);
    if (ta.current.stunnedUntil !== null) blocked = !director.fire([0, 1, 0]);
  }
  expect(blocked).toBe(true);
  expect(run.current.status).toBe('PLAYING');
  at(COUNTDOWN_MS + 60_000);
  expect(run.current.status).toBe('ENDED');
  expect((run as TimeAttackRun).result('r')).not.toBeNull();
});

test('처치 시각은 판정 중에 시계가 흘러도 발사 시각이다 (처치 간격이 발사 간격보다 짧아지지 않게)', () => {
  // 시계를 읽을 때마다 3ms씩 흐르는 기기 (판정·네이티브 호출 사이에 ms가 넘어가는 상황)
  let clock = 0;
  const read = () => (clock += 3);
  const core = new GameCore(GUN, () => `00000000-0000-4000-8000-${String(++clock).padStart(12, '0')}`);
  const authority = new LocalHitAuthority((id) => core.getState().targets.find((t) => t.id === id), () => GUN);
  core.connect(authority);
  const run = new TimeAttackRun(2, 'G', [DUMMY], 0);
  let ids = 0;
  const director = new BattleDirector(core, authority, run, {
    enemyStats: [DUMMY],
    spawn: { kind: 'continuous', alive: 3, respawnMs: 500, pickCode: () => 'DUMMY' },
    originHeading: 0,
    random: () => 0.5,
    newId: () => `e${++ids}`,
    now: read,
  });
  clock = COUNTDOWN_MS;
  director.tick(COUNTDOWN_MS);
  const fired: number[] = [];
  for (let n = 0; n < 2; n++) {
    const target = director.visibleEnemies[0];
    const p = director.positionOf(target);
    const len = Math.hypot(...p);
    clock = COUNTDOWN_MS + 1_000 + n * 100 - 3; // 다음 read()가 이 값 + 3
    fired.push(clock + 3);
    expect(director.fire([p[0] / len, p[1] / len, p[2] / len])).toBe(true);
  }
  run.tick(COUNTDOWN_MS + 60_000);
  expect(run.result('r')!.kills.map((k) => k.atMs + COUNTDOWN_MS)).toEqual(fired);
});

test('적마다 설정의 행동 값대로 움직인다: 돌격형은 빨리 와서 더 가까이 멈추고 세게 때린다', () => {
  const CHARGER: EnemyStats = { code: 'CHARGER', name: '돌격', hp: 100, radiusM: 0.35, role: 'CHARGER', speedMps: 0.9, stopDistanceM: 1.2, attackEveryMs: 2000, attackDamage: 20, attackWarnMs: 500 };
  const stage: StageDef = { ...STAGE, waves: [{ enemies: [{ code: 'CHARGER', count: 1 }, { code: 'DUMMY', count: 1 }] }] };
  let clock = 0;
  let ids = 0;
  const core = new GameCore(GUN, () => `s${++ids}`);
  const authority = new LocalHitAuthority((id) => core.getState().targets.find((t) => t.id === id), () => GUN);
  core.connect(authority);
  const run = new StoryRun(stage, 3, 'G', 0);
  const director = new BattleDirector(core, authority, run, {
    enemyStats: [DUMMY, CHARGER],
    spawn: { kind: 'waves', waveSpec: () => run.waveEnemies() },
    originHeading: 0,
    random: () => 0.5,
    newId: () => `e${++ids}`,
    now: () => clock,
  });
  const at = (t: number) => {
    clock = t;
    director.tick(t);
  };
  at(WAVE_INTRO_MS);
  // 돌격형: 약 4.6m → 1.2m를 0.9m/s로 약 4초, 멈추고 2초 뒤 첫 공격. 정찰 드론은 8초에 1.8m 정도만 온다
  for (let t = WAVE_INTRO_MS; t <= WAVE_INTRO_MS + 8_000; t += 100) at(t);
  const [charger, dummy] = director.visibleEnemies;
  expect(charger.behavior.role).toBe('CHARGER');
  expect(charger.distance).toBe(1.2);
  expect(dummy.distance).toBeGreaterThan(2);
  // 돌격형만 붙어서 때렸다 (20씩)
  expect((100 - run.current.hp) % 20).toBe(0);
  expect(run.current.hp).toBeLessThan(100);
});

test('멈추는 거리가 나오는 거리 이상인 적도 그 자리에서 공격한다, 피해 0인 적은 때리지 않는다', () => {
  const FAR: EnemyStats = { code: 'FAR', name: '먼 적', hp: 100, radiusM: 0.3, stopDistanceM: 5, attackEveryMs: 1000, attackDamage: 10 };
  const HARMLESS: EnemyStats = { code: 'HARMLESS', name: '무해', hp: 100, radiusM: 0.3, stopDistanceM: 5, attackEveryMs: 1000, attackDamage: 0 };
  for (const [stats, expectHit] of [[FAR, true], [HARMLESS, false]] as const) {
    const stage: StageDef = { ...STAGE, waves: [{ enemies: [{ code: stats.code, count: 1 }] }] };
    let clock = 0;
    let ids = 0;
    const core = new GameCore(GUN, () => `s${++ids}`);
    const authority = new LocalHitAuthority((id) => core.getState().targets.find((t) => t.id === id), () => GUN);
    core.connect(authority);
    const run = new StoryRun(stage, 3, 'G', 0);
    const director = new BattleDirector(core, authority, run, {
      enemyStats: [stats],
      spawn: { kind: 'waves', waveSpec: () => run.waveEnemies() },
      originHeading: 0,
      random: () => 0.5,
      newId: () => `e${++ids}`,
      now: () => clock,
    });
    for (let t = WAVE_INTRO_MS; t <= WAVE_INTRO_MS + 3_000; t += 100) {
      clock = t;
      director.tick(t);
    }
    expect(run.current.hp < 100).toBe(expectHit);
  }
});

test('연출 사건: 공격 경고 → 공격, 명중 → 처치 순서로 보낸다', () => {
  const { director, at, lookAt, setClock } = setup();
  const events: string[] = [];
  director.onEvent((e) => events.push(e.kind === 'hit' ? (e.killed ? 'kill' : 'hit') : e.kind));
  at(WAVE_INTRO_MS);
  // 다가와서 멈춘 뒤 첫 공격까지
  let t = WAVE_INTRO_MS;
  while (!events.includes('attack') && t < WAVE_INTRO_MS + 60_000) at((t += 100));
  expect(events.indexOf('aimed')).toBeGreaterThanOrEqual(0);
  expect(events.indexOf('aimed')).toBeLessThan(events.indexOf('attack'));
  // 같은 공격에 경고는 한 번
  expect(events.filter((e) => e === 'aimed').length).toBe(events.filter((e) => e === 'attack').length);
  setClock(t + 100);
  director.fire(lookAt(director.positionOf(director.visibleEnemies[0])));
  expect(events[events.length - 1]).toBe('kill');
});
