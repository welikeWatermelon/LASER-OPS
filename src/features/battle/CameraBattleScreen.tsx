import { CameraView, useCameraPermissions } from 'expo-camera';
import { randomUUID } from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useIsFocused } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Alert, Linking, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useGameConfig } from '@/features/config/GameConfigProvider';
import { rankingQueue } from '@/features/ranking/rankingServices';
import { useSession } from '@/features/session/SessionProvider';
import { storyQueue } from '@/features/story/storyServices';
import { Brackets, RecBadge } from '@/features/ui/Hud';
import { colors, common, fonts } from '@/features/ui/theme';
import { isWithinHitCone } from '@/game/aim';
import { BattleDirector, type BattleEnemy } from '@/game/battleDirector';
import { type GameConfig, stageEnemyNames } from '@/game/gameConfig';
import { GameCore } from '@/game/gameCore';
import { LocalHitAuthority } from '@/game/hitAuthority';
import { headingOf, project } from '@/game/lookSpace';
import { StoryRun } from '@/game/storyRun';
import { PLAYER_MAX_HP, type StageDef } from '@/game/storyStages';
import { COMBO_WINDOW_MS, comboBonusPercent, pickRankingEnemy, RANKING_SEASON_MIN_CONFIG_VERSION, TimeAttackRun } from '@/game/timeAttack';
import type { Vec3 } from '@/game/types';
import type { RankingRunAnswer } from '@/net/rankingClient';
import type { StoryResultAnswer } from '@/net/storyClient';

import { BattleResult, type BattleSummary } from './BattleResult';
import { EnemyShape } from './EnemyShape';
import { type SubmitOutcome, submitThroughQueue } from './submitResult';
import { useLook } from './useLook';

/**
 * 전투 시계 (ms). 판 도중 기기 시간이 바뀌어도(NTP 보정 등) 거꾸로 가지 않게 단조 시계를 쓴다.
 * 시각 자체가 아니라 판 안의 간격만 쓰므로 기준점은 상관없다
 */
const gameClock = () => performance.now();

/** 화면 가로 시야각. 가로 모드에서 뒷면 기본 카메라 미리보기를 꽉 채웠을 때 대략 값 (명중 판정과는 무관, 그리기만) */
const HFOV_DEG = 60;
/** 화면 갱신 간격. 시간·발사는 매 프레임 처리하고 다시 그리기만 30Hz로 줄인다 */
const RENDER_INTERVAL_MS = 33;

export type BattleMode = { kind: 'story'; stageCode: string } | { kind: 'ranking' };

/**
 * 화면 5·6(전투)와 10(결과). 카메라 화면 위에 적을 띄우고 폰을 돌려 조준한다 (Expo Go에서 되는 카메라+자이로 방식).
 * 진짜 AR(ViroReact 앵커·거리 측정)은 개발 빌드에서 이 화면의 그리기 부분만 갈아끼운다. 판정·기록은 src/game이 한다.
 */
export function CameraBattleScreen({ mode: initialMode }: { mode: BattleMode }) {
  const { config: liveConfig } = useGameConfig();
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
      <NightVisionFilter dark={withoutCamera} />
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
};

function createGame(config: GameConfig, stage: StageDef | undefined, originHeading: number): Game {
  const weapon = config.weapons[0];
  const now = gameClock();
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
    now: gameClock,
  });
  return { core, director, run, startedAt: now };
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
      const now = gameClock();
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
            <Text style={styles.seasonWarn}>{`최신 게임 설정(v${RANKING_SEASON_MIN_CONFIG_VERSION} 이상)을 못 받아서, 이번 판은 연습으로만 할 수 있어요 (랭킹에 오르지 않아요)`}</Text>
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
        <View style={[styles.topRight, { top: insets.top + 12, right: insets.right + 16 }]}>
          <RecBadge label="STANDBY" />
        </View>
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

  return <BattleHud game={phase.game} stage={stage} forward={forward} dragHandlers={dragHandlers} onEnd={finish} />;
}

function BattleHud({
  game,
  stage,
  forward,
  dragHandlers,
  onEnd,
}: {
  game: Game;
  stage: StageDef | undefined;
  forward: React.RefObject<Vec3>;
  dragHandlers: object;
  onEnd: (game: Game) => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { core, director, run } = game;
  const [, setFrame] = useState(0);
  const firing = useRef(false);
  const hurtUntil = useRef(0);
  /** 피격 감지: 스토리는 HP가 줄면, 타임어택은 새 경직이 생기면 */
  const hurtKey = () => (run instanceof StoryRun ? -run.current.hp : (run.current.stunnedUntil ?? 0));
  const lastHurtKey = useRef(hurtKey());
  const lastHitShot = useRef<string | null>(null);
  const hitMarkerUntil = useRef(0);
  const ended = useRef(false);
  const coreState = useSyncExternalStore(core.subscribe, core.getState);
  const announcedWave = useRef(-1);
  const lastRenderAt = useRef(0);

  // 매 프레임: 시간 흐르기 → 누르고 있으면 발사 → 화면 다시 그리기
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const now = gameClock();
      director.tick(now);
      if (firing.current && director.fire(forward.current)) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      const { status } = run.current;
      const key = hurtKey();
      if (key > lastHurtKey.current) {
        hurtUntil.current = now + 350;
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      }
      lastHurtKey.current = key;
      const shot = core.getState().lastShot;
      if (shot?.hit && shot.shotId !== lastHitShot.current) {
        lastHitShot.current = shot.shotId;
        hitMarkerUntil.current = now + 160;
      }
      if (status !== 'PLAYING' && status !== 'COUNTDOWN') {
        if (!ended.current) {
          ended.current = true;
          // 마지막 명중·피격이 보이게 잠깐 뒤에 결과로
          setTimeout(() => onEnd(game), 700);
        }
      }
      if (now - lastRenderAt.current >= RENDER_INTERVAL_MS) {
        lastRenderAt.current = now;
        setFrame((n) => (n + 1) % 1_000_000);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [core, director, forward, game, onEnd, run]);

  const now = gameClock();
  const f = forward.current;
  const current = run.current;
  const timeAttack = run instanceof TimeAttackRun ? run : null;
  const bossEnemy = director.visibleEnemies.find((e) => e.behavior.role === 'BOSS');
  const story = run instanceof StoryRun ? run : null;
  const waveIntro = story !== null && now < run.waveReadyAt();
  const totalWaves = run instanceof StoryRun ? stage!.waves.length : null;
  // 스토리 웨이브는 0부터 센다 (StoryRun), 랭킹은 1부터
  const waveNo = run instanceof StoryRun ? current.wave + 1 : current.wave;
  const aim = director.aim(f);
  // aimAtTargets는 빗나가도 가장 가까운 각도의 적 id를 담으므로, 조준 표시는 명중 범위 안일 때만
  const lockedEnemy = aim?.targetId ? director.visibleEnemies.find((e) => e.id === aim.targetId) : undefined;
  const locked = !!lockedEnemy && !!aim && isWithinHitCone(aim.measurement.angleDeg, aim.measurement.distanceM, lockedEnemy.radius);
  const reloading = coreState.reloadingUntil !== null && now < coreState.reloadingUntil;
  const canReload = !reloading && coreState.ammo < coreState.weapon.magazineSize;
  const reloadProgress = reloading ? 1 - (coreState.reloadingUntil! - now) / coreState.weapon.reloadMs : 1;
  const elapsed = Math.floor((now - game.startedAt) / 1000);
  const accuracy = 'hits' in current && current.shots > 0 ? Math.round((current.hits / current.shots) * 100) : null;

  useEffect(() => {
    if (story && !waveIntro && announcedWave.current !== waveNo && current.status === 'PLAYING') {
      announcedWave.current = waveNo;
      AccessibilityInfo.announceForAccessibility(`웨이브 ${waveNo} 시작`);
    }
  }, [story, waveIntro, waveNo, current.status]);

  const quit = () => {
    Alert.alert('그만둘까요?', story ? '이번 판은 실패로 기록돼요.' : '그만두면 이번 판은 랭킹에 기록되지 않아요.', [
      { text: '계속하기', style: 'cancel' },
      {
        text: '그만두기',
        style: 'destructive',
        onPress: () => run.quit(gameClock()),
      },
    ]);
  };

  return (
    <View style={StyleSheet.absoluteFill} {...dragHandlers}>
      {/* 적 */}
      {director.visibleEnemies.map((enemy) => (
        <EnemyMarker
          key={enemy.id}
          enemy={enemy}
          position={director.positionOf(enemy)}
          hp={director.hpOf(enemy)}
          forward={f}
          width={width}
          height={height}
          targeted={locked && lockedEnemy?.id === enemy.id}
          now={now}
        />
      ))}

      {/* 보스 HP (화면 위 가운데) */}
      {bossEnemy && (
        <View
          pointerEvents="none"
          style={[styles.bossBar, { top: insets.top + 10 }]}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`${bossEnemy.name} HP`}
          accessibilityValue={{ min: 0, max: bossEnemy.maxHp, now: director.hpOf(bossEnemy) }}
        >
          <Text style={styles.hudCode}>{bossEnemy.name}</Text>
          <View style={styles.bossTrack}>
            <View style={[styles.bossFill, { width: `${(director.hpOf(bossEnemy) / bossEnemy.maxHp) * 100}%` }]} />
          </View>
        </View>
      )}

      {/* 피격: 화면 가장자리가 붉게 */}
      {now < hurtUntil.current && <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.hurt]} />}

      {/* 조준점 */}
      <View pointerEvents="none" style={[styles.crosshair, { left: width / 2 - 28, top: height / 2 - 28 }]}>
        <Brackets size={12} color={locked ? colors.danger : colors.accent} />
        <View style={[styles.crossDot, locked && { backgroundColor: colors.danger }]} />
        {now < hitMarkerUntil.current && <Text style={styles.hitMarker}>✕</Text>}
      </View>

      {/* 웨이브 안내 (스토리) */}
      {story && waveIntro && current.status === 'PLAYING' && (
        <View pointerEvents="none" style={[styles.waveBanner, { top: height * 0.22 }]}>
          <Text style={styles.waveTitle}>
            WAVE {waveNo}
            {totalWaves ? ` / ${totalWaves}` : ''}
          </Text>
          <Text style={styles.waveSub}>{`적 ${story.waveEnemies().reduce((n, e) => n + e.count, 0)}기 접근 중 · ${Math.ceil((run.waveReadyAt() - now) / 1000)}`}</Text>
        </View>
      )}

      {/* 카운트다운 (타임어택) */}
      {timeAttack && timeAttack.current.status === 'COUNTDOWN' && (
        <View pointerEvents="none" style={[styles.waveBanner, { top: height * 0.2 }]}>
          <Text style={styles.countdown}>{Math.max(1, Math.ceil((timeAttack.playStartsAt - now) / 1000))}</Text>
          <Text style={styles.waveSub}>60초 동안 최대한 많이 잡으세요 · 연속 처치 콤보</Text>
        </View>
      )}

      {/* 경직 (타임어택) */}
      {timeAttack?.current.stunnedUntil != null && now < timeAttack.current.stunnedUntil && (
        <View pointerEvents="none" style={[styles.waveBanner, { top: height * 0.62 }]}>
          <Text style={styles.stunned}>STUNNED</Text>
        </View>
      )}

      {/* 위쪽 HUD */}
      <View style={[styles.topLeft, { top: insets.top + 10, left: insets.left + 16 }]} pointerEvents="none">
        <Text style={styles.hudCode}>{story ? `STORY ${stage!.code}` : 'RANKING // TIME ATTACK'}</Text>
        {story ? (
          <Text style={styles.hudText}>{`WAVE ${waveNo}${totalWaves ? `/${totalWaves}` : ''} · 남은 적 ${story.current.remainingInWave} · 처치 ${current.kills}`}</Text>
        ) : (
          <>
            <Text style={styles.score}>{timeAttack!.current.score.toLocaleString()}</Text>
            <Text style={styles.hudText}>{`처치 ${current.kills}`}</Text>
          </>
        )}
        {accuracy !== null && <Text style={styles.hudSub}>{`명중률 ${accuracy}%`}</Text>}
      </View>
      <View style={[styles.topRight, { top: insets.top + 10, right: insets.right + 16 }]}>
        <RecBadge />
        {timeAttack ? (
          <Text
            style={[styles.timer, timeAttack.remainingMs(now) <= 10_000 && { color: colors.danger }]}
            accessibilityLabel={`남은 시간 ${Math.ceil(timeAttack.remainingMs(now) / 1000)}초`}
          >
            {(timeAttack.remainingMs(now) / 1000).toFixed(1)}
          </Text>
        ) : (
          <Text style={styles.hudText}>{`${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`}</Text>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel="그만두기" hitSlop={10} onPress={quit} style={styles.quit}>
          <Text style={styles.quitLabel}>■ 그만두기</Text>
        </Pressable>
      </View>

      {/* HP (스토리) */}
      {story && (
        <View
          style={[styles.hpBox, { bottom: insets.bottom + 18, left: insets.left + 16 }]}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="내 HP"
          accessibilityValue={{
            min: 0,
            max: PLAYER_MAX_HP,
            now: story.current.hp,
          }}
        >
          <Text style={styles.hudCode}>{`HP ${story.current.hp}`}</Text>
          <View style={styles.hpTrack}>
            <View style={[styles.hpFill, { width: `${(story.current.hp / PLAYER_MAX_HP) * 100}%` }, story.current.hp <= 30 && { backgroundColor: colors.danger }]} />
          </View>
        </View>
      )}

      {/* 콤보 (타임어택) */}
      {timeAttack && (
        <View style={[styles.hpBox, { bottom: insets.bottom + 18, left: insets.left + 16 }]} accessible accessibilityLabel={`콤보 ${timeAttack.current.combo}`}>
          <Text style={[styles.hudCode, timeAttack.current.combo >= 2 && { color: colors.warn }]}>
            {timeAttack.current.combo >= 2 ? `COMBO x${timeAttack.current.combo}  +${comboBonusPercent(timeAttack.current.combo)}%` : 'COMBO -'}
          </Text>
          <View style={styles.hpTrack}>
            <View
              style={[
                styles.hpFill,
                {
                  width: `${(timeAttack.comboRemainingMs(now) / COMBO_WINDOW_MS) * 100}%`,
                  backgroundColor: colors.warn,
                },
              ]}
            />
          </View>
        </View>
      )}

      {/* 탄약·장전 */}
      <View style={[styles.ammoBox, { bottom: insets.bottom + 18, right: insets.right + 150 }]}>
        <Text style={styles.ammo}>{reloading ? 'RELOAD' : `${coreState.ammo}`}</Text>
        <Text style={styles.hudSub}>{reloading ? `${Math.round(reloadProgress * 100)}%` : `/ ${coreState.weapon.magazineSize} · ${coreState.weapon.name}`}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="장전"
          accessibilityState={{ disabled: !canReload }}
          disabled={!canReload}
          onPress={() => core.reload(gameClock())}
          style={({ pressed }) => [styles.reload, pressed && common.buttonPressed, !canReload && common.buttonDisabled]}
        >
          <Text style={styles.reloadLabel}>R 장전</Text>
        </Pressable>
      </View>

      {/* 발사: 누르고 있으면 연사 */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="발사"
        accessibilityHint="누르고 있으면 계속 쏴요"
        onPressIn={() => {
          firing.current = true;
        }}
        onPressOut={() => {
          firing.current = false;
        }}
        style={({ pressed }) => [styles.fire, { bottom: insets.bottom + 24, right: insets.right + 24 }, pressed && styles.firePressed]}
      >
        <Text style={styles.fireLabel}>FIRE</Text>
      </Pressable>
    </View>
  );
}

function EnemyMarker({
  enemy,
  position,
  hp,
  forward,
  width,
  height,
  targeted,
  now,
}: {
  enemy: BattleEnemy;
  position: Vec3;
  hp: number;
  forward: Vec3;
  width: number;
  height: number;
  targeted: boolean;
  now: number;
}) {
  const p = project(position, forward, width, height, HFOV_DEG);
  const { role, stopDistanceM, attackWarnMs } = enemy.behavior;
  const attacking = enemy.distance <= stopDistanceM;
  const charging = attacking && enemy.nextAttackAt !== null && enemy.nextAttackAt - now < attackWarnMs;

  if (!p.onScreen) {
    // 화면 밖: 가장자리에 방향 화살표
    const margin = 36;
    const cos = Math.cos(p.edgeAngle);
    const sin = Math.sin(p.edgeAngle);
    const t = Math.min((width / 2 - margin) / Math.max(1e-6, Math.abs(cos)), (height / 2 - margin) / Math.max(1e-6, Math.abs(sin)));
    return (
      <View
        pointerEvents="none"
        style={[
          styles.arrow,
          {
            left: width / 2 + cos * t - 14,
            top: height / 2 + sin * t - 14,
            transform: [{ rotate: `${p.edgeAngle}rad` }],
          },
        ]}
      >
        <Text style={[styles.arrowGlyph, attacking && { color: colors.danger }]}>▶</Text>
      </View>
    );
  }

  const size = Math.max(28, Math.min(role === 'BOSS' ? 320 : 220, enemy.radius * 2 * p.pxPerMeter));
  const ring = charging ? colors.danger : targeted ? colors.danger : colors.text;
  // 저격 드론이 쏘기 직전: 적에서 화면 가운데(나)로 빨간 조준선
  const aimLine =
    role === 'RANGED' && charging
      ? (() => {
          const dx = width / 2 - p.x;
          const dy = height / 2 - p.y;
          const len = Math.hypot(dx, dy);
          return (
            <View
              pointerEvents="none"
              style={[
                styles.aimLine,
                { left: (p.x + width / 2) / 2 - len / 2, top: (p.y + height / 2) / 2 - 1, width: len, transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }] },
              ]}
            />
          );
        })()
      : null;
  return (
    <>
    {aimLine}
    <View
      pointerEvents="none"
      style={[
        styles.enemy,
        {
          left: p.x - size / 2,
          top: p.y - size / 2,
          width: size,
          height: size,
        },
      ]}
    >
      <View style={[styles.hpMini, { top: -12, width: size }]}>
        <View style={[styles.hpMiniFill, { width: `${(hp / enemy.maxHp) * 100}%` }]} />
      </View>
      <EnemyShape role={role} size={size} color={ring} charging={charging} />
      {charging && <Text style={[styles.warnMark, { top: -30 }]}>!</Text>}
      <Text style={[styles.enemyLabel, { top: size + 4 }]} numberOfLines={1}>{`${enemy.name} ${enemy.distance.toFixed(1)}m`}</Text>
    </View>
    </>
  );
}

/** 카메라 화면을 야간 투시경처럼: 초록 막 + 가장자리 어둡게 */
const NightVisionFilter = memo(function NightVisionFilter({ dark }: { dark: boolean }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: dark ? colors.background : 'rgba(18, 255, 90, 0.2)',
          },
        ]}
      />
      {dark && <GridFloor />}
      <LinearGradient colors={['rgba(0,8,2,0.85)', 'transparent']} style={[styles.vignette, { top: 0, height: '28%' }]} />
      <LinearGradient colors={['transparent', 'rgba(0,8,2,0.85)']} style={[styles.vignette, { bottom: 0, height: '30%' }]} />
      <LinearGradient colors={['rgba(0,8,2,0.8)', 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.vignetteSide, { left: 0 }]} />
      <LinearGradient colors={['transparent', 'rgba(0,8,2,0.8)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.vignetteSide, { right: 0 }]} />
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
  hurt: { borderWidth: 18, borderColor: 'rgba(255, 75, 75, 0.45)' },
  crosshair: {
    position: 'absolute',
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  crossDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accent,
  },
  hitMarker: {
    position: 'absolute',
    color: colors.text,
    fontSize: 30,
    fontWeight: '900',
  },
  waveBanner: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: 4,
  },
  waveTitle: {
    color: colors.accent,
    fontFamily: fonts.mono,
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: 6,
  },
  waveSub: { color: colors.text, fontFamily: fonts.mono, fontSize: 14 },
  topLeft: { position: 'absolute', gap: 2 },
  topRight: { position: 'absolute', alignItems: 'flex-end', gap: 4 },
  hudCode: {
    color: colors.accent,
    fontFamily: fonts.mono,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 2,
  },
  hudText: { color: colors.text, fontFamily: fonts.mono, fontSize: 13 },
  hudSub: { color: colors.muted, fontFamily: fonts.mono, fontSize: 11 },
  quit: {
    marginTop: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: 'rgba(2, 8, 3, 0.6)',
  },
  quitLabel: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  hpBox: { position: 'absolute', width: 200, gap: 4 },
  hpTrack: {
    height: 8,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: 'rgba(2, 8, 3, 0.6)',
  },
  hpFill: { height: '100%', backgroundColor: colors.accent },
  ammoBox: { position: 'absolute', alignItems: 'flex-end', gap: 2 },
  ammo: {
    color: colors.text,
    fontFamily: fonts.mono,
    fontSize: 30,
    fontWeight: '900',
  },
  reload: {
    marginTop: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: 'rgba(2, 8, 3, 0.6)',
  },
  reloadLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
    fontFamily: fonts.mono,
  },
  fire: {
    position: 'absolute',
    width: 104,
    height: 104,
    borderRadius: 52,
    borderWidth: 2,
    borderColor: colors.accent,
    backgroundColor: 'rgba(61, 255, 122, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  firePressed: { backgroundColor: colors.accent },
  countdown: {
    color: colors.accent,
    fontFamily: fonts.mono,
    fontSize: 96,
    fontWeight: '900',
  },
  stunned: {
    color: colors.danger,
    fontFamily: fonts.mono,
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 6,
  },
  score: {
    color: colors.text,
    fontFamily: fonts.mono,
    fontSize: 30,
    fontWeight: '900',
  },
  timer: {
    color: colors.text,
    fontFamily: fonts.mono,
    fontSize: 30,
    fontWeight: '900',
  },
  fireLabel: {
    color: colors.text,
    fontFamily: fonts.mono,
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 3,
  },
  arrow: {
    position: 'absolute',
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowGlyph: { color: colors.warn, fontSize: 22 },
  enemy: { position: 'absolute', alignItems: 'center' },
  aimLine: { position: 'absolute', height: 2, backgroundColor: 'rgba(255, 75, 75, 0.75)' },
  warnMark: { position: 'absolute', color: colors.danger, fontFamily: fonts.mono, fontSize: 22, fontWeight: '900' },
  bossBar: { position: 'absolute', alignSelf: 'center', alignItems: 'center', gap: 4 },
  bossTrack: { width: 280, maxWidth: '40%', height: 8, borderWidth: 1, borderColor: colors.warn, backgroundColor: 'rgba(2, 8, 3, 0.6)' },
  bossFill: { height: '100%', backgroundColor: colors.warn },
  hpMini: {
    position: 'absolute',
    height: 4,
    backgroundColor: 'rgba(2, 8, 3, 0.7)',
  },
  hpMiniFill: { height: '100%', backgroundColor: colors.danger },
  enemyLabel: {
    position: 'absolute',
    color: colors.text,
    fontFamily: fonts.mono,
    fontSize: 10,
    width: 160,
    textAlign: 'center',
  },
});
