import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, AppState, type AppStateStatus } from 'react-native';

import { HudThemeProvider } from '@/features/ui/hudTheme';
import { BattleDirector } from '@/game/battleDirector';
import { GameCore } from '@/game/gameCore';
import { LocalHitAuthority } from '@/game/hitAuthority';
import { StoryRun, WAVE_INTRO_MS } from '@/game/storyRun';
import type { StageDef } from '@/game/storyStages';
import { BattleClock } from '@/game/battleClock';
import { COUNTDOWN_MS, TimeAttackRun } from '@/game/timeAttack';
import type { EnemyStats, Vec3, WeaponStats } from '@/game/types';

import * as Haptics from 'expo-haptics';

import { BattleHudV2, type BattleGame } from '../BattleHudV2';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
// 3D는 jest에서 못 그린다. 테스트가 정한 상태를 HUD에 알려주기만 한다
let mockGfxStatus: 'loading' | 'ready' | 'failed' = 'loading';
jest.mock('@/gfx/Battle3D', () => ({
  Battle3D: (p: { onStatus: (s: string) => void }) => {
    const { useEffect } = require('react');
    useEffect(() => p.onStatus(mockGfxStatus), []);
    return null;
  },
}));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'l', Medium: 'm', Heavy: 'h' },
  NotificationFeedbackType: { Warning: 'w' },
}));
jest.mock('expo-font', () => ({ ...jest.requireActual('expo-font'), useFonts: () => [true] }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const GUN: WeaponStats = { code: 'P17', name: 'P17', damage: 100, rpm: 400, magazineSize: 17, reloadMs: 1600 };
const DRONE: EnemyStats = { code: 'DUMMY', name: '정찰 드론', hp: 100, radiusM: 0.3 };
const BOSS: EnemyStats = { code: 'BOSS', name: '지휘 기체', hp: 2000, radiusM: 0.8, role: 'BOSS', rankingWeight: 0 };
const STAGE: StageDef = {
  code: '1-5',
  chapter: 1,
  order: 5,
  name: '지휘 기체',
  waves: [{ enemies: [{ code: 'BOSS', count: 1 }] }],
  stars: { minHpRatio: 0.5, minAccuracy: 0.7 },
};

let clock = 0;
const now = () => clock;

function makeGame(kind: 'ranking' | 'story', gameNow: () => number = now): BattleGame {
  let ids = 0;
  const core = new GameCore(GUN, () => `s${++ids}`);
  const authority = new LocalHitAuthority(
    (id) => core.getState().targets.find((t) => t.id === id),
    () => GUN,
  );
  core.connect(authority);
  const run = kind === 'story' ? new StoryRun(STAGE, 3, 'P17', 0) : new TimeAttackRun(3, 'P17', [DRONE], 0);
  const director = new BattleDirector(core, authority, run, {
    enemyStats: [DRONE, BOSS],
    spawn: run instanceof StoryRun ? { kind: 'waves', waveSpec: () => run.waveEnemies() } : { kind: 'continuous', alive: 3, respawnMs: 600, pickCode: () => 'DUMMY' },
    originHeading: 0,
    random: () => 0.5,
    newId: () => `e${++ids}`,
    now: gameNow,
  });
  return { core, director, run, startedAt: 0 };
}

const forward = { current: [0, 1, 0] as Vec3 };

/** 프레임 루프를 테스트가 한 프레임씩 돌린다 */
let frames: FrameRequestCallback[] = [];
async function step(ms: number) {
  clock += ms;
  const run = frames;
  frames = [];
  await act(async () => {
    run.forEach((cb) => cb(clock));
  });
}

beforeEach(() => {
  mockGfxStatus = 'loading';
  clock = 0;
  frames = [];
  jest.useFakeTimers();
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
    frames.push(cb);
    return frames.length;
  });
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {});
  (Haptics.impactAsync as jest.Mock).mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

async function renderHud(game: BattleGame, stage?: StageDef, onEnd: (g: BattleGame) => void = () => {}) {
  return await render(
    <HudThemeProvider>
      <BattleHudV2 game={game} stage={stage} forward={forward} dragHandlers={{}} onEnd={onEnd} clock={now} />
    </HudThemeProvider>,
  );
}

/** 처음 바라본 방향(북쪽)에 있는 적을 정면으로 */
function lookAt(game: BattleGame) {
  const p = game.director.positionOf(game.director.visibleEnemies[0]);
  const n = Math.hypot(...p);
  forward.current = [p[0] / n, p[1] / n, p[2] / n];
}

test('랭킹: 남은 시간·점수·탄약·FIRE·AIM·장전·일시정지가 보인다', async () => {
  const game = makeGame('ranking');
  clock = COUNTDOWN_MS;
  game.director.tick(clock);
  await renderHud(game);
  expect(screen.getByText('1:00')).toBeTruthy();
  expect(screen.getByLabelText('탄약 17 / 17')).toBeTruthy();
  expect(screen.getByText('FIRE')).toBeTruthy();
  expect(screen.getByLabelText('정조준')).toBeTruthy();
  expect(screen.getByLabelText('장전')).toBeTruthy();
  expect(screen.getByLabelText('일시정지 메뉴')).toBeTruthy();
  expect(screen.getByText('P17')).toBeTruthy();
});

test('스토리 보스전: 보스 이름과 보스 HP, 내 HP가 보인다', async () => {
  const game = makeGame('story');
  clock = WAVE_INTRO_MS;
  game.director.tick(clock);
  await renderHud(game, STAGE);
  expect(screen.getByText('1-5 · 지휘 기체')).toBeTruthy();
  expect(screen.getByLabelText('지휘 기체 HP')).toBeTruthy();
  expect(screen.getByLabelText('내 HP')).toBeTruthy();
});

test('탄약이 5발 이하면 LOW AMMO, 장전 중이면 RELOADING과 FIRE 자리에 장전 중', async () => {
  const game = makeGame('ranking');
  clock = COUNTDOWN_MS;
  game.director.tick(clock);
  for (let i = 0; i < 12; i++) {
    clock += 200;
    game.director.fire([0, 0, -1]);
  }
  const view = await renderHud(game);
  expect(screen.getByText('LOW AMMO')).toBeTruthy();
  await act(async () => {
    game.core.reload(clock);
  });
  await view.rerender(
    <HudThemeProvider>
      <BattleHudV2 game={game} stage={undefined} forward={forward} dragHandlers={{}} onEnd={() => {}} clock={now} />
    </HudThemeProvider>,
  );
  expect(screen.getByText('RELOADING')).toBeTruthy();
  expect(screen.getByText('장전 중')).toBeTruthy();
});

test('랭킹: FIRE를 누르고 있으면 적을 맞혀 처치 ✕ + 데미지 숫자 + 점수, 진동은 발사 light·처치 medium', async () => {
  const game = makeGame('ranking');
  clock = COUNTDOWN_MS;
  await renderHud(game);
  await step(16);
  lookAt(game);
  await fireEvent(screen.getByLabelText('발사'), 'pressIn');
  await step(16);
  expect(game.run.current.kills).toBe(1);
  expect(screen.getByText('+100')).toBeTruthy();
  // 데미지 숫자 100 + 점수 100
  expect(screen.getAllByText('100').length).toBeGreaterThanOrEqual(2);
  const styles = (Haptics.impactAsync as jest.Mock).mock.calls.map((c) => c[0]);
  expect(styles).toContain('l');
  expect(styles).toContain('m');
  expect(screen.getByText(/^COMBO|^처치/)).toBeTruthy();
});

test('시간이 끝나면 onEnd를 한 번만 부른다', async () => {
  const game = makeGame('ranking');
  const onEnd = jest.fn();
  clock = COUNTDOWN_MS;
  await renderHud(game, undefined, onEnd);
  await step(16);
  await step(60_000);
  await step(16);
  await step(16);
  await act(async () => {
    jest.advanceTimersByTime(1_000);
  });
  expect(onEnd).toHaveBeenCalledTimes(1);
});

test('적의 공격: 조준당함 띠(저격형) → 피격 heavy 진동, 띠는 사격과 함께 끝', async () => {
  const SENTRY: EnemyStats = {
    code: 'RANGED',
    name: '센트리 건',
    hp: 100,
    radiusM: 0.3,
    role: 'RANGED',
    stopDistanceM: 4.8,
    attackEveryMs: 2_000,
    attackDamage: 15,
    attackWarnMs: 1_000,
  };
  let ids = 0;
  const core = new GameCore(GUN, () => `s${++ids}`);
  const authority = new LocalHitAuthority(
    (id) => core.getState().targets.find((t) => t.id === id),
    () => GUN,
  );
  core.connect(authority);
  const stage: StageDef = { ...STAGE, code: '1-2', waves: [{ enemies: [{ code: 'RANGED', count: 1 }] }] };
  const run = new StoryRun(stage, 3, 'P17', 0);
  const director = new BattleDirector(core, authority, run, {
    enemyStats: [SENTRY],
    spawn: { kind: 'waves', waveSpec: () => run.waveEnemies() },
    originHeading: 0,
    random: () => 0.5,
    newId: () => `e${++ids}`,
    now,
  });
  forward.current = [0, 1, 0];
  clock = WAVE_INTRO_MS;
  await renderHud({ core, director, run, startedAt: 0 }, stage);
  await step(16); // 나타나서 그 자리에서 공격 준비 (4.8m)
  await step(1_100); // 공격 1초 전 → 경고
  expect(screen.getByText(/^조준당함 · /)).toBeTruthy();
  await step(1_000); // 사격
  expect((Haptics.impactAsync as jest.Mock).mock.calls.map((c) => c[0])).toContain('h');
  expect(screen.queryByText(/^조준당함 · /)).toBeNull();
  expect(run.current.hp).toBe(85);
});

test('3D가 준비되면 2D 총·2D 적 모양 대신 3D가 그리고, 조준한 적에는 빨간 꺾쇠만', async () => {
  mockGfxStatus = 'ready';
  const game = makeGame('ranking');
  clock = COUNTDOWN_MS;
  // 처음엔 적 반대쪽(남쪽)을 본다
  forward.current = [0, -1, 0];
  await renderHud(game);
  await step(16);
  expect(screen.queryByTestId('gun-2d')).toBeNull();
  expect(screen.queryByTestId('target-brackets')).toBeNull();
  // 적을 정면에 두면 조준이 잠겨 그 적에 빨간 꺾쇠
  lookAt(game);
  // 다시 그리기는 30Hz라 한 번 넘게
  await step(40);
  expect(screen.getByTestId('target-brackets')).toBeTruthy();
});

test('3D를 못 그리면 2D 총으로', async () => {
  mockGfxStatus = 'failed';
  const game = makeGame('ranking');
  await renderHud(game);
  await step(16);
  expect(screen.getByTestId('gun-2d')).toBeTruthy();
});

describe('일시정지: 게임 시간이 멈춘다', () => {
  type Button = { text: string; onPress?: () => void };
  let alertSpy: jest.SpyInstance;
  let appStateSpy: jest.SpyInstance;
  let appStateListener: ((s: AppStateStatus) => void) | undefined;
  beforeEach(() => {
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    appStateListener = undefined;
    appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_, l) => {
      appStateListener = l as (s: AppStateStatus) => void;
      return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
    });
  });
  // 중간 단언이 실패해도 다음 테스트로 새지 않게
  afterEach(() => {
    alertSpy.mockRestore();
    appStateSpy.mockRestore();
  });
  const lastButtons = () => alertSpy.mock.calls.at(-1)![2] as Button[];
  const lastOptions = () => alertSpy.mock.calls.at(-1)![3] as { cancelable?: boolean; onDismiss?: () => void };

  async function renderPausable() {
    const battleClock = new BattleClock(now);
    const game = makeGame('ranking', battleClock.now);
    clock = COUNTDOWN_MS;
    forward.current = [0, -1, 0];
    await render(
      <HudThemeProvider>
        <BattleHudV2 game={game} forward={forward} dragHandlers={{}} onEnd={() => {}} clock={battleClock.now} pauser={battleClock} stage={undefined} />
      </HudThemeProvider>,
    );
    await step(40);
    return { battleClock, game };
  }

  test('메뉴가 열려 있는 동안 남은 시간·적이 멈추고, 계속하기를 누르면 이어진다', async () => {
    const { battleClock, game } = await renderPausable();
    await step(5_000);
    expect(screen.getByText('0:55')).toBeTruthy();
    const enemy = game.director.visibleEnemies[0];
    const before = enemy.distance;

    await fireEvent.press(screen.getByLabelText('일시정지 메뉴'));
    expect(battleClock.paused).toBe(true);
    expect(alertSpy.mock.calls.at(-1)![1]).toContain('시간이 멈췄어요');
    await step(20_000);
    expect(screen.getByText('0:55')).toBeTruthy();
    expect(enemy.distance).toBe(before);

    await act(async () => lastButtons().find((b) => b.text === '계속하기')!.onPress!());
    expect(battleClock.paused).toBe(false);
    await step(1_000);
    expect(screen.getByText('0:54')).toBeTruthy();
    expect(enemy.distance).toBeLessThan(before);
  });

  test('그만두기를 누르면 판이 끝나고 시계도 풀린다', async () => {
    const { battleClock, game } = await renderPausable();
    await fireEvent.press(screen.getByLabelText('일시정지 메뉴'));
    await act(async () => lastButtons().find((b) => b.text === '그만두기')!.onPress!());
    expect(battleClock.paused).toBe(false);
    expect((game.run as TimeAttackRun).abandoned).toBe(true);
  });

  test.each(['background', 'inactive'] as const)('앱이 %s가 되면 멈추고, 돌아오면 일시정지 메뉴가 뜬다', async (away) => {
    const { battleClock } = await renderPausable();
    const listener = appStateListener;
    // iOS 제어 센터·앱 전환기·전화 수신 화면은 inactive만 온다
    await act(async () => listener!(away));
    expect(battleClock.paused).toBe(true);
    await step(30_000);
    expect(screen.getByText('1:00')).toBeTruthy();
    await act(async () => listener!('active'));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(battleClock.paused).toBe(true);
    await act(async () => lastButtons().find((b) => b.text === '계속하기')!.onPress!());
    expect(battleClock.paused).toBe(false);
  });

  test('Android 뒤로 가기로 메뉴를 닫아도 이어지고, 메뉴는 두 번 열리지 않는다', async () => {
    const { battleClock } = await renderPausable();
    await fireEvent.press(screen.getByLabelText('일시정지 메뉴'));
    await fireEvent.press(screen.getByLabelText('일시정지 메뉴'));
    // 메뉴가 열린 동안 앱이 가려졌다 돌아와도 새 메뉴를 띄우지 않는다
    await act(async () => appStateListener!('inactive'));
    await act(async () => appStateListener!('active'));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(lastOptions().cancelable).toBe(true);
    await act(async () => lastOptions().onDismiss!());
    expect(battleClock.paused).toBe(false);
  });
});

describe('HUD 글꼴', () => {
  test('한글이 있으면 Noto Sans KR, 숫자·영문만 있으면 Barlow', async () => {
    const { hasHangul, HudText } = require('../hudV2Parts');
    const { HUD_THEMES } = require('@/features/ui/hudTheme');
    expect(hasHangul('장전 중')).toBe(true);
    expect(hasHangul(['웨이브 ', 2, '/3'])).toBe(true);
    expect(hasHangul('0:38')).toBe(false);
    expect(hasHangul(17)).toBe(false);
    const theme = HUD_THEMES.v2;
    await render(
      <>
        <HudText theme={theme} size={14}>
          장전 중
        </HudText>
        <HudText theme={theme} size={38} weight="semibold">
          0:38
        </HudText>
      </>,
    );
    const flat = (t: string) => Object.assign({}, ...[screen.getByText(t).props.style].flat(3).filter(Boolean));
    expect(flat('장전 중')).toMatchObject({ fontFamily: 'NotoSansKR-HUD-Bold' });
    expect(flat('장전 중').fontWeight).toBeUndefined();
    expect(flat('0:38')).toMatchObject({ fontFamily: 'BarlowCondensed_600SemiBold' });
  });
});
