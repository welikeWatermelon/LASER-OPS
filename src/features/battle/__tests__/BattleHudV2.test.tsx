import { act, render, screen } from '@testing-library/react-native';

import { HudThemeProvider } from '@/features/ui/hudTheme';
import { BattleDirector } from '@/game/battleDirector';
import { GameCore } from '@/game/gameCore';
import { LocalHitAuthority } from '@/game/hitAuthority';
import { StoryRun, WAVE_INTRO_MS } from '@/game/storyRun';
import type { StageDef } from '@/game/storyStages';
import { COUNTDOWN_MS, TimeAttackRun } from '@/game/timeAttack';
import type { EnemyStats, Vec3, WeaponStats } from '@/game/types';

import { BattleHudV2, type BattleGame } from '../BattleHudV2';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(), notificationAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'l', Medium: 'm', Heavy: 'h' }, NotificationFeedbackType: { Warning: 'w' } }));
jest.mock('@expo-google-fonts/barlow-condensed', () => ({ useFonts: () => [true], BarlowCondensed_600SemiBold: 1, BarlowCondensed_700Bold: 2 }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const GUN: WeaponStats = { code: 'P17', name: 'P17', damage: 100, rpm: 400, magazineSize: 17, reloadMs: 1600 };
const DRONE: EnemyStats = { code: 'DUMMY', name: '정찰 드론', hp: 100, radiusM: 0.3 };
const BOSS: EnemyStats = { code: 'BOSS', name: '지휘 기체', hp: 2000, radiusM: 0.8, role: 'BOSS', rankingWeight: 0 };
const STAGE: StageDef = { code: '1-5', chapter: 1, order: 5, name: '지휘 기체', waves: [{ enemies: [{ code: 'BOSS', count: 1 }] }], stars: { minHpRatio: 0.5, minAccuracy: 0.7 } };

let clock = 0;
const now = () => clock;

function makeGame(kind: 'ranking' | 'story'): BattleGame {
  let ids = 0;
  const core = new GameCore(GUN, () => `s${++ids}`);
  const authority = new LocalHitAuthority((id) => core.getState().targets.find((t) => t.id === id), () => GUN);
  core.connect(authority);
  const run = kind === 'story' ? new StoryRun(STAGE, 3, 'P17', 0) : new TimeAttackRun(3, 'P17', [DRONE], 0);
  const director = new BattleDirector(core, authority, run, {
    enemyStats: [DRONE, BOSS],
    spawn: run instanceof StoryRun ? { kind: 'waves', waveSpec: () => run.waveEnemies() } : { kind: 'continuous', alive: 3, respawnMs: 600, pickCode: () => 'DUMMY' },
    originHeading: 0,
    random: () => 0.5,
    newId: () => `e${++ids}`,
    now,
  });
  return { core, director, run, startedAt: 0 };
}

const forward = { current: [0, 1, 0] as Vec3 };

beforeEach(() => {
  clock = 0;
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 0);
});

async function renderHud(game: BattleGame, stage?: StageDef) {
  return await render(
    <HudThemeProvider>
      <BattleHudV2 game={game} stage={stage} forward={forward} dragHandlers={{}} onEnd={() => {}} clock={now} />
    </HudThemeProvider>,
  );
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
