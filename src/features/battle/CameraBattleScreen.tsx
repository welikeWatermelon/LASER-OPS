import { CameraView, useCameraPermissions } from 'expo-camera';
import { randomUUID } from 'expo-crypto';
import { useKeepAwake } from 'expo-keep-awake';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useIsFocused } from 'expo-router';
import { memo, useCallback, useState } from 'react';
import { AccessibilityInfo, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useGameConfig } from '@/features/config/GameConfigProvider';
import { type HudTheme, useHudTheme } from '@/features/ui/hudTheme';
import { rankingQueue } from '@/features/ranking/rankingServices';
import { useSession } from '@/features/session/SessionProvider';
import { storyQueue } from '@/features/story/storyServices';
import { Brackets, RecBadge } from '@/features/ui/Hud';
import { colors, common, fonts } from '@/features/ui/theme';
import { BattleClock } from '@/game/battleClock';
import { BattleDirector } from '@/game/battleDirector';
import { type GameConfig, stageEnemyNames } from '@/game/gameConfig';
import { GameCore } from '@/game/gameCore';
import { LocalHitAuthority } from '@/game/hitAuthority';
import { headingOf } from '@/game/lookSpace';
import { StoryRun } from '@/game/storyRun';
import type { StageDef } from '@/game/storyStages';
import type { Vec3 } from '@/game/types';
import { pickRankingEnemy, RANKING_SEASON_MIN_CONFIG_VERSION, TimeAttackRun } from '@/game/timeAttack';
import type { RankingRunAnswer } from '@/net/rankingClient';
import type { StoryResultAnswer } from '@/net/storyClient';

import { BattleHudV2 } from './BattleHudV2';
import { BattleResult, type BattleSummary } from './BattleResult';
import { type SubmitOutcome, submitThroughQueue } from './submitResult';
import { useLook } from './useLook';

/**
 * 바탕 시계 (ms). 판 도중 기기 시간이 바뀌어도(NTP 보정 등) 거꾸로 가지 않게 단조 시계를 쓴다.
 * 시각 자체가 아니라 판 안의 간격만 쓰므로 기준점은 상관없다. 판마다 이걸 바탕으로 멈출 수 있는 BattleClock을 만든다
 */
const monotonic = () => performance.now();

export type BattleMode = { kind: 'story'; stageCode: string } | { kind: 'ranking' };

/**
 * 화면 5·6(전투)와 10(결과). 카메라 화면 위에 적을 띄우고 폰을 돌려 조준한다 (Expo Go에서 되는 카메라+자이로 방식).
 * 진짜 AR(ViroReact 앵커·거리 측정)은 개발 빌드에서 이 화면의 그리기 부분만 갈아끼운다. 판정·기록은 src/game이 한다.
 */
export function CameraBattleScreen({ mode: initialMode }: { mode: BattleMode }) {
  const { config: liveConfig } = useGameConfig();
  const { theme: hudTheme } = useHudTheme();
  // 한 판 동안은 설정을 고정한다 (중간에 새 설정을 받아도 이번 판은 시작할 때 값으로)
  const [config, setConfig] = useState<GameConfig>(liveConfig);
  const [mode, setMode] = useState(initialMode);
  const [attempt, setAttempt] = useState(0);
  const [permission, requestPermission] = useCameraPermissions();
  const [withoutCamera, setWithoutCamera] = useState(false);
  const focused = useIsFocused();
  useKeepAwake();

  const stage = mode.kind === 'story' ? config.stages.find((s) => s.code === mode.stageCode) : undefined;
  if (mode.kind === 'story' && !stage) {
    return <Notice title="스테이지를 찾지 못했어요" body={`폰의 게임 설정(v${config.version})에 ${mode.stageCode}가 없어요. 스토리 목록에서 다시 골라 주세요.`} />;
  }

  if (!permission) return <View style={styles.screen} />;
  if (!permission.granted && !withoutCamera) {
    return (
      <Notice
        title="카메라를 켜야 해요"
        body="주변 공간을 비춰 전장으로 만들기 위해 카메라를 써요. 찍은 화면은 저장하거나 보내지 않아요."
        actions={[
          permission.canAskAgain
            ? {
                label: '카메라 허용',
                onPress: () => void requestPermission(),
                primary: true,
              }
            : {
                label: '설정에서 허용하기',
                onPress: () => void Linking.openSettings(),
                primary: true,
              },
          {
            label: '카메라 없이 해보기',
            onPress: () => setWithoutCamera(true),
          },
        ]}
      />
    );
  }

  return (
    <View style={styles.screen}>
      {!withoutCamera && <CameraView style={StyleSheet.absoluteFill} facing="back" active={focused} animateShutter={false} />}
      <CameraFilter dark={withoutCamera} theme={hudTheme} />
      <BattleSession
        key={`${mode.kind}-${mode.kind === 'story' ? mode.stageCode : ''}-${attempt}`}
        config={config}
        stage={stage}
        onRetry={() => {
          setConfig(liveConfig);
          setAttempt((n) => n + 1);
        }}
        onNextStage={(code) => {
          setConfig(liveConfig);
          setMode({ kind: 'story', stageCode: code });
          setAttempt((n) => n + 1);
        }}
      />
    </View>
  );
}

type Phase = { kind: 'briefing' } | { kind: 'playing'; game: Game } | { kind: 'ended'; summary: BattleSummary };

type Game = {
  core: GameCore;
  director: BattleDirector;
  run: StoryRun | TimeAttackRun;
  startedAt: number;
  /** 이 판의 시계. 일시정지하면 멈춘다 */
  clock: BattleClock;
};

function createGame(config: GameConfig, stage: StageDef | undefined, originHeading: number): Game {
  const weapon = config.weapons[0];
  const clock = new BattleClock(monotonic);
  const now = clock.now();
  const core = new GameCore(weapon, randomUUID);
  const authority = new LocalHitAuthority(
    (id) => core.getState().targets.find((t) => t.id === id),
    (code) => config.weapons.find((w) => w.code === code),
  );
  core.connect(authority);
  const run = stage ? new StoryRun(stage, config.version, weapon.code, now) : new TimeAttackRun(config.version, weapon.code, config.enemies, now);
  const director = new BattleDirector(core, authority, run, {
    enemyStats: config.enemies,
    spawn:
      run instanceof StoryRun
        ? { kind: 'waves', waveSpec: () => run.waveEnemies() }
        : // 타임어택: 화면에 늘 3마리, 잡으면 0.6초 뒤 하나씩. 적 종류는 설정의 적 중 무작위 (적 4종이 생기면 섞여 나온다)
          {
            kind: 'continuous',
            alive: 3,
            respawnMs: 600,
            pickCode: () => pickRankingEnemy(config.enemies, Math.random()),
          },
    originHeading,
    newId: randomUUID,
    now: clock.now,
  });
  return { core, director, run, startedAt: now, clock };
}

function BattleSession({
  config,
  stage,
  onRetry,
  onNextStage,
}: {
  config: GameConfig;
  stage: StageDef | undefined;
  onRetry: () => void;
  onNextStage: (code: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const { theme: hudTheme } = useHudTheme();
  const { forward, source, dragHandlers } = useLook();
  const [phase, setPhase] = useState<Phase>({ kind: 'briefing' });
  const { state: session } = useSession();
  const userId = session?.status === 'signed-in' ? session.user.id : null;

  const start = () => {
    const game = createGame(config, stage, headingOf(forward.current));
    setPhase({ kind: 'playing', game });
    AccessibilityInfo.announceForAccessibility('전투 시작. 폰을 돌려 적을 찾으세요');
  };

  const finish = useCallback(
    (game: Game) => {
      // 게임 시간 (일시정지한 동안은 빠진다)
      const now = game.clock.now();
      const { run } = game;
      const summary: BattleSummary =
        run instanceof StoryRun
          ? {
              kind: 'story',
              stage: stage!,
              cleared: run.current.status === 'CLEARED',
              localStars: run.localStars(),
              hpLeft: run.current.hp,
              shots: run.current.shots,
              hits: run.current.hits,
              kills: run.current.kills,
              playMs: now - game.startedAt,
              nextStage: nextStageOf(config, stage!),
              submit: Promise.resolve<SubmitOutcome<StoryResultAnswer> | null>(null),
            }
          : {
              kind: 'ranking',
              score: run.current.score,
              kills: run.current.kills,
              shots: run.current.shots,
              hits: run.current.hits,
              bestCombo: run.current.bestCombo,
              abandoned: run.abandoned,
              submit: Promise.resolve<SubmitOutcome<RankingRunAnswer> | null>(null),
            };
      if (userId) {
        if (summary.kind === 'story' && run instanceof StoryRun) {
          const result = run.result(randomUUID());
          if (result) {
            summary.submit = submitThroughQueue(
              storyQueue,
              userId,
              result,
              (a, b) => a.resultId === b.resultId,
              (a, r) => a.resultId === r.resultId,
            );
          }
        } else if (summary.kind === 'ranking' && run instanceof TimeAttackRun) {
          const result = run.result(randomUUID());
          if (result) {
            summary.submit = submitThroughQueue(
              rankingQueue,
              userId,
              result,
              (a, b) => a.runId === b.runId,
              (a, r) => a.runId === r.runId,
            );
          }
        }
      }
      setPhase({ kind: 'ended', summary });
    },
    [config, stage, userId],
  );

  if (phase.kind === 'briefing') {
    return (
      <View style={[StyleSheet.absoluteFill, styles.center]} {...dragHandlers}>
        <View style={styles.briefing}>
          <Brackets size={14} />
          <Text style={styles.code}>{stage ? `STORY // ${stage.code}` : 'RANKING // TIME ATTACK'}</Text>
          <Text style={common.heading}>{stage ? stage.name : '60초 타임어택'}</Text>
          {stage?.briefing ? <Text style={styles.briefingText}>{`" ${stage.briefing} "`}</Text> : null}
          {stage && <Text style={styles.enemyList}>{`출현: ${stageEnemyNames(stage, config)}`}</Text>}
          {!stage && config.version < RANKING_SEASON_MIN_CONFIG_VERSION && (
            <Text
              style={styles.seasonWarn}
            >{`최신 게임 설정(v${RANKING_SEASON_MIN_CONFIG_VERSION} 이상)을 못 받아서, 이번 판은 연습으로만 할 수 있어요 (랭킹에 오르지 않아요)`}</Text>
          )}
          <Text style={styles.warnTitle}>⚠ 주변을 먼저 확인하세요</Text>
          <Text style={common.body}>계단·차도·물가나 사람이 많은 곳에서는 하지 마세요. 화면만 보고 걷지 말고, 제자리에서 몸을 돌려 조준해요.</Text>
          <Text style={common.body}>
            {source === 'drag' ? '이 기기는 자이로가 없어서 화면을 끌어 둘러봐요.' : '폰을 가로로 들고 정면을 본 상태에서 시작하세요. 적은 그 방향 좌우에서 나와요.'}
          </Text>
          <View style={styles.row}>
            <Pressable accessibilityRole="button" onPress={start} style={({ pressed }) => [common.button, pressed && common.buttonPressed]}>
              <Text style={common.buttonLabel}>시작</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => router.back()} style={({ pressed }) => [common.buttonSecondary, pressed && common.buttonPressed]}>
              <Text style={[common.buttonLabel, common.buttonSecondaryLabel]}>나가기</Text>
            </Pressable>
          </View>
        </View>
        {/* REC 표시는 야간 작전 테마에서만 (v2 실사 톤에서는 뺌) */}
        {hudTheme.id === 'nightOps' && (
          <View style={[styles.topRight, { top: insets.top + 12, right: insets.right + 16 }]}>
            <RecBadge label="STANDBY" />
          </View>
        )}
      </View>
    );
  }

  if (phase.kind === 'ended') {
    return (
      <View style={[StyleSheet.absoluteFill, styles.resultBackdrop]}>
        <BattleResult summary={phase.summary} signedIn={userId !== null} onRetry={onRetry} onNext={onNextStage} />
      </View>
    );
  }

  const game = phase.game;
  return <BattleHudV2 game={game} stage={stage} forward={forward} dragHandlers={dragHandlers} onEnd={() => finish(game)} clock={game.clock.now} pauser={game.clock} />;
}

/** 카메라 화면 위 막: v2는 가장자리만 살짝 어둡게, 야간 작전은 초록 막 + 짙은 가장자리 */
const CameraFilter = memo(function CameraFilter({ dark, theme }: { dark: boolean; theme: HudTheme }) {
  const edge = theme.vignette;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {(dark || theme.cameraTint) && <View style={[StyleSheet.absoluteFill, { backgroundColor: dark ? colors.background : (theme.cameraTint ?? 'transparent') }]} />}
      {dark && <GridFloor />}
      <LinearGradient colors={[edge, 'transparent']} style={[styles.vignette, { top: 0, height: '28%' }]} />
      <LinearGradient colors={['transparent', edge]} style={[styles.vignette, { bottom: 0, height: '30%' }]} />
      <LinearGradient colors={[edge, 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.vignetteSide, { left: 0 }]} />
      <LinearGradient colors={['transparent', edge]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.vignetteSide, { right: 0 }]} />
    </View>
  );
});

/** 카메라 없이 할 때 바닥 느낌의 격자 */
function GridFloor() {
  return (
    <View style={StyleSheet.absoluteFill}>
      {Array.from({ length: 12 }, (_, i) => (
        <View key={i} style={[styles.gridLine, { top: `${50 + i * i * 0.35}%` }]} />
      ))}
    </View>
  );
}

function Notice({ title, body, actions = [] }: { title: string; body: string; actions?: { label: string; onPress: () => void; primary?: boolean }[] }) {
  return (
    <View style={[styles.screen, styles.center]}>
      <View style={styles.briefing}>
        <Brackets size={14} />
        <Text style={common.heading}>{title}</Text>
        <Text style={common.body}>{body}</Text>
        <View style={styles.row}>
          {actions.map((a) => (
            <Pressable
              key={a.label}
              accessibilityRole="button"
              onPress={a.onPress}
              style={({ pressed }) => [a.primary ? common.button : common.buttonSecondary, pressed && common.buttonPressed]}
            >
              <Text style={[common.buttonLabel, !a.primary && common.buttonSecondaryLabel]}>{a.label}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" onPress={() => router.back()} style={({ pressed }) => [common.buttonSecondary, pressed && common.buttonPressed]}>
            <Text style={[common.buttonLabel, common.buttonSecondaryLabel]}>뒤로</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** 이 스테이지 다음 스테이지 (설정 순서 기준). 마지막이면 null */
export function nextStageOf(config: GameConfig, stage: StageDef): string | null {
  const i = config.stages.findIndex((s) => s.code === stage.code);
  return i >= 0 && i + 1 < config.stages.length ? config.stages[i + 1].code : null;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  briefing: {
    maxWidth: 560,
    padding: 24,
    gap: 10,
    backgroundColor: 'rgba(2, 8, 3, 0.82)',
  },
  code: {
    color: colors.accent,
    fontFamily: fonts.mono,
    fontSize: 12,
    letterSpacing: 3,
  },
  briefingText: { color: colors.text, fontSize: 15, lineHeight: 22, fontStyle: 'italic' },
  enemyList: { color: colors.muted, fontFamily: fonts.mono, fontSize: 12 },
  seasonWarn: { color: colors.warn, fontSize: 13 },
  warnTitle: {
    color: colors.warn,
    fontSize: 15,
    fontWeight: '800',
    marginTop: 4,
  },
  resultBackdrop: { backgroundColor: 'rgba(2, 8, 3, 0.86)' },
  vignette: { position: 'absolute', left: 0, right: 0 },
  vignetteSide: { position: 'absolute', top: 0, bottom: 0, width: '18%' },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(61, 255, 122, 0.12)',
  },
  topRight: { position: 'absolute', alignItems: 'flex-end', gap: 4 },
});

/** onEnd를 판마다 고정해서, 화면이 다시 그려져도 HUD 프레임 루프가 끊겼다 다시 걸리지 않게 */
function PlayingHud({
  game,
  stage,
  forward,
  dragHandlers,
  finish,
}: {
  game: Game;
  stage: StageDef | undefined;
  forward: React.RefObject<Vec3>;
  dragHandlers: object;
  finish: (game: Game) => void;
}) {
  const onEnd = useCallback(() => finish(game), [finish, game]);
  return <BattleHudV2 game={game} stage={stage} forward={forward} dragHandlers={dragHandlers} onEnd={onEnd} clock={game.clock.now} pauser={game.clock} />;
}
