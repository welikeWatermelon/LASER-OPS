import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Alert, AppState, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type HudTheme, useHudTheme } from '@/features/ui/hudTheme';
import type { Gfx3DStatus } from '@/gfx/Battle3D';
import { loadBattle3D } from '@/gfx/loadBattle3D';
import { isWithinHitCone } from '@/game/aim';
import type { BattleDirector, BattleEnemy, BattleEvent } from '@/game/battleDirector';
import type { GameCore } from '@/game/gameCore';
import { project, sideOf } from '@/game/lookSpace';
import type { StageDef } from '@/game/storyStages';
import { PLAYER_MAX_HP } from '@/game/storyStages';
import { StoryRun } from '@/game/storyRun';
import { COMBO_WINDOW_MS, comboBonusPercent, STUN_MS, TIME_LIMIT_MS, TimeAttackRun } from '@/game/timeAttack';
import type { Vec3 } from '@/game/types';

import { EnemyShape } from './EnemyShape';
import { Bar, GunSilhouette, HitMarker, HudText, HurtArc, LaserLine, OffscreenMarker, PauseIcon, ProgressRing, ReloadIcon, Reticle } from './hudV2Parts';

/**
 * 화면 가로 시야각. 명중 판정과는 무관, 그리기만.
 * 정조준(AIM)은 총 자세와 조준점만 바꾸고 시야는 그대로 둔다. 카메라 영상은 확대되지 않는데
 * 적만 확대해 그리면 폰을 돌릴 때 적이 배경보다 빠르게 미끄러지기 때문이다 (카메라 zoom은 기기에서 값을 맞춘 뒤)
 */
export const HFOV_DEG = 60;
/** 화면 갱신 간격. 시간·발사는 매 프레임 처리하고 다시 그리기만 30Hz로 줄인다 */
const RENDER_INTERVAL_MS = 33;

/** 손맛 피드백 시간 (명세 3번 표) */
export const FEEDBACK = {
  hitMarkMs: 100,
  killMarkMs: 250,
  /** 피격 방향 호·붉은 가장자리 */
  hurtMs: 1_000,
  /** 적 HP 막대는 맞은 뒤 이 시간만 보인다 */
  enemyHpShowMs: 3_000,
  /** 총구 섬광·반동 */
  muzzleMs: 40,
  recoilMs: 90,
  /** 데미지·점수 숫자가 떠오르는 시간 */
  floatMs: 650,
  /** 조준당함 띠 (센트리 건 레이저 1.2s와 같게, 실제 길이는 적의 경고 시간) */
  aimedMinMs: 1_200,
  /** 탄약 부족 기준 */
  lowAmmo: 5,
} as const;

/** 안전 영역: 좌우 56pt, 아래 21pt 안에는 버튼을 두지 않는다 (시안 v2) */
const SAFE_SIDE = 56;
const SAFE_BOTTOM = 21;

export type BattleGame = {
  core: GameCore;
  director: BattleDirector;
  run: StoryRun | TimeAttackRun;
  startedAt: number;
};

type Floater = { id: number; position: Vec3; text: string; color: 'text' | 'accent'; startedAt: number; durationMs: number; dy: number };

/**
 * 전투 HUD v2 (dev/orders/002 2·3번). 시안 "v2 · 흰색 실사 FPS" 01·04·07의 배치·크기.
 * 게임 코어·연출 사건만 보고 그린다 (CLAUDE.md "HUD는 게임 코어 상태만 보고 그린다").
 */
export function BattleHudV2({
  game,
  stage,
  forward,
  dragHandlers,
  onEnd,
  clock,
  pauser,
}: {
  game: BattleGame;
  stage: StageDef | undefined;
  forward: React.RefObject<Vec3>;
  dragHandlers: object;
  onEnd: (game: BattleGame) => void;
  clock: () => number;
  /** 일시정지 메뉴가 열려 있는 동안(앱이 뒤로 가 있는 동안 포함) 게임 시간을 멈춘다 (2026-12-22 결정). clock과 같은 시계 */
  pauser?: { pause(): void; resume(): void };
}) {
  const { theme } = useHudTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { core, director, run } = game;
  const [, setFrame] = useState(0);
  const [aiming, setAiming] = useState(false);
  // 3D(적·총)를 다 읽기 전이나 실패하면 2D로 그린다
  // 3D 파일을 불러오지 못하면 처음부터 2D
  const Battle3D = loadBattle3D()?.Battle3D ?? null;
  const [gfx3d, setGfx3d] = useState<Gfx3DStatus>(Battle3D ? 'loading' : 'failed');
  const onFps3d = useCallback((v: number) => {
    if (__DEV__) fx.current.fps = v;
  }, []);
  const firing = useRef(false);
  const ended = useRef(false);
  const lastRenderAt = useRef(0);
  const announcedWave = useRef(-1);
  // 연출 상태 (ref: 매 프레임 바뀌고 다시 그리기는 30Hz)
  const fx = useRef({
    hitUntil: 0,
    killUntil: 0,
    hurtUntil: 0,
    hurtAt: [0, 0, 0] as Vec3,
    muzzleUntil: 0,
    recoilUntil: 0,
    enemyHitAt: new Map<string, number>(),
    floaters: [] as Floater[],
    nextFloaterId: 1,
    lastFireAt: -Infinity,
    aimedUntil: 0,
    aimedFrom: null as { enemyId: string; position: Vec3 } | null,
    wasReloading: false,
    /** 3D 총 화면의 초당 프레임 (개발 확인용) */
    fps: 0,
  });
  const coreState = useSyncExternalStore(core.subscribe, core.getState);
  // 남은 타이머 정리 (진동·결과 넘기기)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
    },
    [],
  );
  const prevScore = useRef(run instanceof TimeAttackRun ? run.current.score : 0);

  // 연출 사건 → 화면·진동 (명세 3번 표)
  useEffect(() => {
    return director.onEvent((event: BattleEvent) => {
      const now = clock();
      const f = fx.current;
      if (event.kind === 'hit') {
        f.floaters.push({ id: f.nextFloaterId++, position: event.position, text: `${event.damage}`, color: 'text', startedAt: now, durationMs: FEEDBACK.floatMs, dy: 0 });
        if (event.killed) {
          f.enemyHitAt.delete(event.enemyId);
          f.killUntil = now + FEEDBACK.killMarkMs;
          if (run instanceof TimeAttackRun) {
            const gained = run.current.score - prevScore.current;
            prevScore.current = run.current.score;
            // 점수는 데미지 숫자 아래에서 조금 더 오래 (겹치지 않게)
            if (gained > 0)
              f.floaters.push({
                id: f.nextFloaterId++,
                position: event.position,
                text: `+${gained}`,
                color: 'accent',
                startedAt: now,
                durationMs: FEEDBACK.floatMs + 250,
                dy: 26,
              });
          }
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        } else {
          f.enemyHitAt.set(event.enemyId, now);
          f.hitUntil = now + FEEDBACK.hitMarkMs;
          // 같은 순간의 발사 진동과 겹치면 한 번만 (발사 light = 명중 light)
          if (now - f.lastFireAt > 20) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
      } else if (event.kind === 'attack') {
        f.hurtUntil = now + FEEDBACK.hurtMs;
        f.hurtAt = event.position;
        // 저격형이 쏘았으면 조준당함 띠도 끝
        if (f.aimedFrom?.enemyId === event.enemyId) f.aimedUntil = now;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      } else if (event.kind === 'aimed' && event.role === 'RANGED') {
        // 띠는 사격(attack)이 오면 끊긴다. 그 전에 적이 쓰러지거나 하면 최대 1.2초 (시안 센트리 건 레이저 길이)
        f.aimedUntil = now + FEEDBACK.aimedMinMs;
        f.aimedFrom = { enemyId: event.enemyId, position: event.position };
        // light 2번
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        timers.current.push(setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light), 120));
      }
    });
  }, [director, run, clock]);

  // 매 프레임: 시간 흐르기 → 누르고 있으면 발사 → (30Hz로) 다시 그리기
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const now = clock();
      director.tick(now);
      const f = fx.current;
      // 발사 시각은 fire 전에 적는다: 명중 사건이 fire 안에서 바로 오기 때문 (진동 두 번 방지)
      if (firing.current) f.lastFireAt = now;
      if (firing.current && director.fire(forward.current)) {
        f.muzzleUntil = now + FEEDBACK.muzzleMs;
        f.recoilUntil = now + FEEDBACK.recoilMs;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      // 장전이 끝나 탄창을 끼우는 순간 light
      const state = core.getState();
      const reloadingNow = state.reloadingUntil !== null && now < state.reloadingUntil;
      if (f.wasReloading && !reloadingNow) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      f.wasReloading = reloadingNow;
      f.floaters = f.floaters.filter((x) => now - x.startedAt < x.durationMs);
      const { status } = run.current;
      if (status !== 'PLAYING' && status !== 'COUNTDOWN' && !ended.current) {
        ended.current = true;
        // 마지막 명중·피격이 보이게 잠깐 뒤에 결과로
        timers.current.push(setTimeout(() => onEnd(game), 700));
      }
      if (now - lastRenderAt.current >= RENDER_INTERVAL_MS) {
        lastRenderAt.current = now;
        setFrame((n) => (n + 1) % 1_000_000);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [core, director, forward, game, onEnd, run, clock]);

  const now = clock();
  const f = forward.current;
  const fxNow = fx.current;
  const current = run.current;
  const timeAttack = run instanceof TimeAttackRun ? run : null;
  const story = run instanceof StoryRun ? run : null;
  const hfov = HFOV_DEG;
  const cx = width / 2;
  const cy = height / 2;
  const left = Math.max(SAFE_SIDE, insets.left) + 6;
  const right = Math.max(SAFE_SIDE, insets.right) + 6;
  const bottom = Math.max(SAFE_BOTTOM, insets.bottom);

  // 조준: 명중 범위 안일 때만 빨강 (aimAtTargets는 빗나가도 가장 가까운 적 id를 준다)
  const aim = director.aim(f);
  const lockedEnemy = aim?.targetId ? director.visibleEnemies.find((e) => e.id === aim.targetId) : undefined;
  const locked = !!lockedEnemy && !!aim && isWithinHitCone(aim.measurement.angleDeg, aim.measurement.distanceM, lockedEnemy.radius);

  // 탄약·장전
  const { ammo, weapon } = coreState;
  const reloading = coreState.reloadingUntil !== null && now < coreState.reloadingUntil;
  const reloadProgress = reloading ? 1 - (coreState.reloadingUntil! - now) / weapon.reloadMs : 1;
  const canReload = !reloading && ammo < weapon.magazineSize;
  const lowAmmo = !reloading && ammo > 0 && ammo <= FEEDBACK.lowAmmo;
  const ammoColor = reloading || ammo === 0 ? theme.danger : lowAmmo ? theme.accent : theme.text;

  // 경직 (랭킹)·피격
  const stunned = timeAttack?.current.stunnedUntil != null && now < timeAttack.current.stunnedUntil;
  const stunProgress = stunned ? (timeAttack!.current.stunnedUntil! - now) / STUN_MS : 0;
  const hurt = now < fxNow.hurtUntil;
  const hurtProj = hurt ? project(fxNow.hurtAt, f, width, height, hfov) : null;
  const hurtAngle = hurtProj ? (hurtProj.onScreen ? Math.atan2(hurtProj.y - cy, hurtProj.x - cx) : hurtProj.edgeAngle) : 0;

  // 조준당함 (저격형)
  const aimedEnemy = now < fxNow.aimedUntil && fxNow.aimedFrom ? director.visibleEnemies.find((e) => e.id === fxNow.aimedFrom!.enemyId) : undefined;
  const aimedSide = aimedEnemy ? sideOf(director.positionOf(aimedEnemy), f, hfov) : null;
  const aimedProj = aimedEnemy ? project(director.positionOf(aimedEnemy), f, width, height, hfov) : null;

  // 가운데 안내: 경직 > 장전 > 탄약 부족
  const center = stunned
    ? { text: '경직', color: theme.danger, bar: stunProgress }
    : reloading
      ? { text: 'RELOADING', color: theme.text, bar: reloadProgress }
      : lowAmmo
        ? { text: 'LOW AMMO', color: theme.accent, bar: null }
        : null;

  const fireDisabled = reloading || stunned || current.status !== 'PLAYING';
  const gunPose: 'idle' | 'fire' | 'reload' | 'aim' = reloading ? 'reload' : now < fxNow.recoilUntil ? 'fire' : aiming ? 'aim' : 'idle';
  const bossEnemy = director.visibleEnemies.find((e) => e.behavior.role === 'BOSS');
  const waveIntro = story !== null && now < run.waveReadyAt();
  const waveNo = story ? current.wave + 1 : current.wave;
  const totalWaves = story ? stage!.waves.length : null;

  useEffect(() => {
    if (story && !waveIntro && announcedWave.current !== waveNo && current.status === 'PLAYING') {
      announcedWave.current = waveNo;
      AccessibilityInfo.announceForAccessibility(`웨이브 ${waveNo} 시작`);
    }
  }, [story, waveIntro, waveNo, current.status]);

  // 일시정지: 메뉴가 열려 있는 동안 게임 시간이 멈춘다 (적·공격·장전·남은 시간·처치 시각 모두)
  const menuOpen = useRef(false);
  const openMenu = () => {
    if (menuOpen.current || ended.current) return;
    menuOpen.current = true;
    firing.current = false;
    pauser?.pause();
    const close = () => {
      menuOpen.current = false;
      pauser?.resume();
    };
    Alert.alert(
      '일시정지',
      story ? '시간이 멈췄어요. 그만두면 이번 판은 실패로 기록돼요.' : '시간이 멈췄어요. 그만두면 이번 판은 랭킹에 기록되지 않아요.',
      [
        { text: '계속하기', style: 'cancel', onPress: close },
        {
          text: '그만두기',
          style: 'destructive',
          onPress: () => {
            run.quit(clock());
            close();
          },
        },
      ],
      // Android 뒤로 가기로 닫아도 계속하기와 같다
      { cancelable: true, onDismiss: close },
    );
  };
  const openMenuRef = useRef(openMenu);
  openMenuRef.current = openMenu;

  // 앱이 뒤로 가거나 가려지면(홈 버튼·제어 센터·전화 수신 화면) 멈추고, 돌아오면 일시정지 메뉴를 띄운다
  useEffect(() => {
    if (!pauser) return;
    let away = false;
    const sub = AppState.addEventListener('change', (state) => {
      // iOS는 제어 센터·알림 센터·앱 전환기·전화 수신 화면에서 'inactive'만 오고 돌아올 수 있어서 그때도 멈춘다
      if (state !== 'active' && !menuOpen.current && !ended.current) {
        away = true;
        pauser.pause();
      } else if (state === 'active' && away) {
        away = false;
        // 메뉴가 열리면서 다시 pause를 부르므로, 메뉴를 닫을 때 한 번에 풀린다
        openMenuRef.current();
      }
    });
    return () => sub.remove();
  }, [pauser]);

  const remainingMs = timeAttack ? timeAttack.remainingMs(now) : 0;
  const remainingText = timeAttack ? `${Math.floor(Math.ceil(remainingMs / 1000) / 60)}:${String(Math.ceil(remainingMs / 1000) % 60).padStart(2, '0')}` : '';
  // 탄약 칸: 시안은 칸 4 + 간격 2. FIRE 위(작은 화면 세로 375pt 포함)까지만 쓰도록 칸을 줄인다
  const segments = Math.max(1, weapon.magazineSize);
  const fireTop = height - (bottom + 85 + 84);
  const ammoColumnMax = fireTop - 68 - 28 - 16 - 8; // 숫자 줄·무기 이름·여백
  const segPitch = Math.max(2, Math.min(6, Math.floor(ammoColumnMax / segments)));
  const segH = segPitch >= 6 ? 4 : segPitch - 1;
  const segGap = segPitch - segH;

  return (
    <View style={StyleSheet.absoluteFill} {...dragHandlers}>
      {/* 3D: 적 5종·파괴 연출·1인칭 총 (expo-gl). 2D 표시(HP 막대·조준 테두리)는 이 위에 */}
      {Battle3D && <Battle3D core={core} director={director} clock={clock} forward={forward} hfovDeg={hfov} aiming={aiming} onStatus={setGfx3d} onFps={onFps3d} />}

      {/* 적 */}
      {director.visibleEnemies.map((enemy) => (
        <EnemyMarkerV2
          key={enemy.id}
          theme={theme}
          enemy={enemy}
          position={director.positionOf(enemy)}
          hp={director.hpOf(enemy)}
          forward={f}
          width={width}
          height={height}
          hfov={hfov}
          targeted={locked && lockedEnemy?.id === enemy.id}
          showHp={now - (fxNow.enemyHitAt.get(enemy.id) ?? -Infinity) < FEEDBACK.enemyHpShowMs}
          now={now}
          shape3d={gfx3d === 'ready'}
        />
      ))}

      {/* 저격형 조준선 */}
      {aimedProj?.onScreen && <LaserLine theme={theme} from={aimedProj} to={{ x: cx, y: cy }} width={width} height={height} />}

      {/* 데미지·점수 숫자 */}
      {fxNow.floaters.map((x) => {
        const p = project(x.position, f, width, height, hfov);
        if (!p.onScreen) return null;
        const t = (now - x.startedAt) / x.durationMs;
        return (
          <View
            key={x.id}
            pointerEvents="none"
            style={[styles.abs, { left: p.x + 18, top: p.y - 30 + x.dy - t * 22, opacity: Math.max(0, 1 - Math.max(0, t - 0.6) / 0.4) }]}
          >
            <HudText theme={theme} size={x.color === 'accent' ? 20 : 22} color={x.color === 'accent' ? theme.accent : theme.text}>
              {x.text}
            </HudText>
          </View>
        );
      })}

      {/* 피격: 붉은 가장자리 + 조준점 둘레 방향 호 */}
      {(hurt || stunned) && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderWidth: 26, borderColor: theme.hurtEdge, backgroundColor: 'rgba(60, 0, 0, 0.12)' }]} />
      )}
      {hurt && (
        <View pointerEvents="none" style={[styles.abs, { left: cx - 120, top: cy - 120 }]}>
          <HurtArc theme={theme} angle={hurtAngle} />
        </View>
      )}

      {/* 조준점 + 명중·처치 표시 */}
      <View pointerEvents="none" style={[styles.abs, styles.center, { left: cx - 52, top: cy - 52, width: 104, height: 104 }]}>
        <Reticle theme={theme} locked={locked} spread={firing.current && now < fxNow.recoilUntil + 150} aiming={aiming} />
        {now < fxNow.killUntil ? (
          <View style={[styles.abs, styles.center, StyleSheet.absoluteFill]}>
            <HitMarker theme={theme} kill />
          </View>
        ) : now < fxNow.hitUntil ? (
          <View style={[styles.abs, styles.center, StyleSheet.absoluteFill]}>
            <HitMarker theme={theme} kill={false} />
          </View>
        ) : null}
      </View>

      {/* 가운데 안내 (경직·장전·탄약 부족) */}
      {center && (
        <View pointerEvents="none" style={[styles.abs, styles.center, { left: cx - 100, width: 200, top: cy - 63, gap: 5 }]}>
          <HudText theme={theme} size={17} color={center.color} style={{ letterSpacing: 2 }}>
            {center.text}
          </HudText>
          {center.bar !== null && <Bar theme={theme} width={110} height={3} ratio={center.bar} color={center.color} />}
        </View>
      )}

      {/* 카운트다운 (랭킹)·웨이브 안내 (스토리) */}
      {timeAttack && timeAttack.current.status === 'COUNTDOWN' && (
        <View pointerEvents="none" style={[styles.abs, styles.center, { left: 0, right: 0, top: height * 0.18 }]}>
          <HudText theme={theme} size={96}>
            {Math.max(1, Math.ceil((timeAttack.playStartsAt - now) / 1000))}
          </HudText>
          <HudText theme={theme} size={16} weight="semibold">{`${TIME_LIMIT_MS / 1000}초 동안 최대한 많이 잡으세요 · 연속 처치 콤보`}</HudText>
        </View>
      )}
      {story && waveIntro && current.status === 'PLAYING' && (
        <View pointerEvents="none" style={[styles.abs, styles.center, { left: 0, right: 0, top: height * 0.2 }]}>
          <HudText theme={theme} size={40} style={{ letterSpacing: 4 }}>{`WAVE ${waveNo}${totalWaves ? ` / ${totalWaves}` : ''}`}</HudText>
          <HudText
            theme={theme}
            size={16}
            weight="semibold"
          >{`적 ${story.waveEnemies().reduce((n, e) => n + e.count, 0)}기 접근 중 · ${Math.ceil((run.waveReadyAt() - now) / 1000)}`}</HudText>
        </View>
      )}

      {/* 1인칭 총: 3D가 준비되기 전·실패하면 2D 총 */}
      {gfx3d !== 'ready' && (
        <View testID="gun-2d" pointerEvents="none" style={[styles.abs, { left: cx - 100, bottom: -10 }]}>
          <GunSilhouette theme={theme} pose={gunPose} flash={now < fxNow.muzzleUntil} />
        </View>
      )}
      {__DEV__ && fxNow.fps > 0 && (
        <View pointerEvents="none" style={[styles.abs, { left, bottom: 4 }]}>
          <HudText theme={theme} size={11} weight="semibold">{`GL ${fxNow.fps}fps`}</HudText>
        </View>
      )}

      {/* 왼쪽 위: 일시정지 */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="일시정지 메뉴"
        hitSlop={8}
        onPress={openMenu}
        style={[styles.abs, styles.circle, { left, top: 14, width: 44, height: 44, borderRadius: 22, borderColor: theme.buttonBorder, backgroundColor: theme.buttonBg }]}
      >
        <PauseIcon color={theme.text} />
      </Pressable>

      {/* 위 가운데: 남은 시간(랭킹) / 스테이지·보스 HP(스토리) / 조준당함 띠 */}
      {timeAttack && (
        <View
          pointerEvents="none"
          style={[styles.abs, styles.center, { left: cx - 80, width: 160, top: 6 }]}
          accessible
          accessibilityLabel={`남은 시간 ${Math.ceil(remainingMs / 1000)}초`}
        >
          <HudText
            theme={theme}
            size={38}
            color={remainingMs <= 10_000 && timeAttack.current.status === 'PLAYING' ? theme.danger : theme.text}
            style={{ letterSpacing: 1, lineHeight: 40 }}
          >
            {remainingText}
          </HudText>
          <Bar theme={theme} width={160} height={3} ratio={remainingMs / TIME_LIMIT_MS} color={theme.text} />
        </View>
      )}
      {story && (
        <View pointerEvents="none" style={[styles.abs, styles.center, { left: cx - 170, width: 340, top: 10, gap: 4 }]}>
          <HudText theme={theme} size={14} weight="semibold" style={{ letterSpacing: 3 }}>
            {bossEnemy ? `${stage!.code} · ${bossEnemy.name}` : `${stage!.code} · WAVE ${waveNo}/${totalWaves} · 남은 적 ${story.current.remainingInWave}`}
          </HudText>
          {bossEnemy && (
            <View
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel={`${bossEnemy.name} HP`}
              accessibilityValue={{ min: 0, max: bossEnemy.maxHp, now: director.hpOf(bossEnemy) }}
            >
              <Bar
                theme={theme}
                width={Math.min(340, width * 0.4)}
                height={7}
                ratio={director.hpOf(bossEnemy) / bossEnemy.maxHp}
                color={theme.danger}
                border="rgba(255,255,255,0.8)"
              />
            </View>
          )}
        </View>
      )}
      {aimedSide && (
        <View pointerEvents="none" style={[styles.abs, { left: cx - 90, width: 180, top: 58, backgroundColor: theme.danger, paddingVertical: 3, alignItems: 'center' }]}>
          <HudText theme={{ ...theme, textShadow: {}, panel: null }} size={15} color="#FFFFFF" style={{ letterSpacing: 2 }}>{`조준당함 · ${aimedSide}`}</HudText>
        </View>
      )}

      {/* 위 오른쪽: 점수·콤보 (랭킹) */}
      {timeAttack && (
        <View pointerEvents="none" style={[styles.abs, { right, top: 10, alignItems: 'flex-end', gap: 2 }]}>
          <HudText theme={theme} size={28} style={{ lineHeight: 30 }}>
            {timeAttack.current.score.toLocaleString()}
          </HudText>
          <HudText theme={theme} size={15} weight="semibold" color={theme.accent}>
            {timeAttack.current.combo >= 2 ? `COMBO ×${(1 + comboBonusPercent(timeAttack.current.combo) / 100).toFixed(1)}` : `처치 ${current.kills}`}
          </HudText>
          <Bar theme={theme} width={84} height={3} ratio={timeAttack.comboRemainingMs(now) / COMBO_WINDOW_MS} color={theme.accent} />
        </View>
      )}

      {/* 왼쪽: HP 세로 막대 (스토리) */}
      {story && (
        <View
          style={[styles.abs, styles.center, { left: left + 4, top: 84, gap: 4 }]}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="내 HP"
          accessibilityValue={{ min: 0, max: PLAYER_MAX_HP, now: story.current.hp }}
        >
          <HudText theme={theme} size={18} color={story.current.hp <= 30 ? theme.danger : theme.text}>{`${story.current.hp}`}</HudText>
          <View style={{ width: 6, height: 110, backgroundColor: theme.track, justifyContent: 'flex-end' }}>
            <View style={{ height: `${(story.current.hp / PLAYER_MAX_HP) * 100}%`, backgroundColor: story.current.hp <= 30 ? theme.danger : theme.text }} />
          </View>
        </View>
      )}

      {/* 오른쪽: 탄약 (숫자 + 칸 + 무기 이름) */}
      <View
        pointerEvents="none"
        style={[styles.abs, { right, top: 68, alignItems: 'flex-end', gap: 3 }]}
        accessible
        accessibilityLabel={`탄약 ${ammo} / ${weapon.magazineSize}`}
      >
        <HudText theme={theme} size={26} color={ammoColor} style={{ lineHeight: 28 }}>
          {`${ammo}`}
          <HudText theme={{ ...theme, panel: null }} size={14} weight="semibold">{` / ${weapon.magazineSize}`}</HudText>
        </HudText>
        <View style={{ flexDirection: 'column-reverse', gap: segGap }}>
          {Array.from({ length: segments }, (_, i) => (
            <View key={i} style={{ width: 12, height: segH, backgroundColor: i < ammo && !reloading ? (lowAmmo ? theme.accent : theme.text) : theme.empty }} />
          ))}
        </View>
        <HudText theme={theme} size={12} weight="semibold" numberOfLines={1} style={{ letterSpacing: 1, maxWidth: 60, textAlign: 'right' }}>
          {weapon.name}
        </HudText>
      </View>

      {/* 왼쪽 엄지: AIM (누를 때마다 정조준 켜고 끄기) */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="정조준"
        accessibilityState={{ selected: aiming }}
        onPress={() => setAiming((a) => !a)}
        style={[
          styles.abs,
          styles.circle,
          {
            left: left + 34,
            bottom: bottom + 85,
            width: 72,
            height: 72,
            borderRadius: 36,
            borderColor: theme.buttonBorder,
            backgroundColor: aiming ? theme.buttonActiveBg : theme.buttonBg,
          },
        ]}
      >
        <HudText
          theme={aiming ? { ...theme, textShadow: {}, panel: null } : theme}
          size={16}
          color={aiming ? theme.buttonActiveText : theme.text}
          style={{ letterSpacing: 1 }}
        >
          AIM
        </HudText>
      </Pressable>

      {/* 오른쪽 엄지: FIRE (누르고 있으면 연사) */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="발사"
        accessibilityHint="누르고 있으면 계속 쏴요"
        accessibilityState={{ disabled: fireDisabled }}
        onPressIn={() => {
          firing.current = true;
        }}
        onPressOut={() => {
          firing.current = false;
        }}
        style={({ pressed }) => [
          styles.abs,
          styles.circle,
          {
            right: right + 30,
            bottom: bottom + 85,
            width: 84,
            height: 84,
            borderRadius: 42,
            borderWidth: 2.5,
            borderColor: theme.buttonBorder,
            backgroundColor: pressed && !fireDisabled ? theme.buttonActiveBg : theme.buttonBg,
            opacity: fireDisabled ? 0.45 : 1,
          },
        ]}
      >
        {({ pressed }) => (
          <HudText
            theme={pressed && !fireDisabled ? { ...theme, textShadow: {}, panel: null } : theme}
            size={18}
            color={pressed && !fireDisabled ? theme.buttonActiveText : theme.text}
            style={{ letterSpacing: 1 }}
          >
            {reloading ? '장전 중' : stunned ? '경직' : 'FIRE'}
          </HudText>
        )}
      </Pressable>

      {/* 장전 (FIRE 왼쪽 아래) */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="장전"
        accessibilityState={{ disabled: !canReload }}
        disabled={!canReload}
        onPress={() => core.reload(clock())}
        style={[
          styles.abs,
          styles.circle,
          {
            right: right + 134,
            bottom: bottom + 37,
            width: 52,
            height: 52,
            borderRadius: 26,
            borderColor: lowAmmo ? theme.accent : theme.buttonBorder,
            backgroundColor: theme.buttonBg,
            opacity: canReload || reloading ? 1 : 0.6,
          },
        ]}
      >
        {reloading && <ProgressRing size={52} progress={reloadProgress} color={theme.text} />}
        <ReloadIcon color={lowAmmo ? theme.accent : theme.text} />
      </Pressable>
    </View>
  );
}

/** 적 하나: 화면 안이면 모양 + (맞은 뒤 3초) HP 막대, 화면 밖이면 가장자리 삼각형 + 거리 */
function EnemyMarkerV2({
  theme,
  enemy,
  position,
  hp,
  forward,
  width,
  height,
  hfov,
  targeted,
  showHp,
  now,
  shape3d,
}: {
  theme: HudTheme;
  enemy: BattleEnemy;
  position: Vec3;
  hp: number;
  forward: Vec3;
  width: number;
  height: number;
  hfov: number;
  targeted: boolean;
  showHp: boolean;
  now: number;
  /** 3D 모델이 그려지는 중이면 2D 모양 대신 조준·공격 직전 테두리만 */
  shape3d: boolean;
}) {
  const p = project(position, forward, width, height, hfov);
  const { role, stopDistanceM, attackWarnMs } = enemy.behavior;
  const charging = enemy.distance <= stopDistanceM && enemy.nextAttackAt !== null && enemy.nextAttackAt - now < attackWarnMs;

  if (!p.onScreen) {
    const margin = 44;
    const cos = Math.cos(p.edgeAngle);
    const sin = Math.sin(p.edgeAngle);
    const t = Math.min((width / 2 - margin) / Math.max(1e-6, Math.abs(cos)), (height / 2 - margin) / Math.max(1e-6, Math.abs(sin)));
    return (
      <View pointerEvents="none" style={[styles.abs, { left: width / 2 + cos * t - 30, top: height / 2 + sin * t - 10 }]}>
        <OffscreenMarker theme={theme} angle={p.edgeAngle} distanceM={enemy.distance} attacking={enemy.distance <= stopDistanceM} />
      </View>
    );
  }

  const size = Math.max(28, Math.min(role === 'BOSS' ? 320 : 220, enemy.radius * 2 * p.pxPerMeter));
  // v2: 어두운 방에서도 윤곽이 보이게 옅은 흰 테두리. 조준·공격 직전엔 빨강
  const color = targeted || charging ? theme.danger : theme.id === 'v2' ? 'rgba(255, 255, 255, 0.55)' : theme.text;
  return (
    <View pointerEvents="none" style={[styles.abs, { left: p.x - size / 2, top: p.y - size / 2, width: size, height: size, alignItems: 'center' }]}>
      {showHp && role !== 'BOSS' && (
        <View style={[styles.abs, { top: -12 }]}>
          <Bar theme={theme} width={64} height={4} ratio={hp / enemy.maxHp} color={theme.text} />
        </View>
      )}
      {shape3d ? (
        (targeted || charging) && <TargetBrackets size={size} color={theme.danger} />
      ) : (
        <EnemyShape role={role} size={size} color={color} charging={charging} theme={theme} />
      )}
    </View>
  );
}

/** 3D 적 위의 조준·공격 직전 표시: 네 귀퉁이 꺾쇠 */
function TargetBrackets({ size, color }: { size: number; color: string }) {
  const arm = Math.max(8, Math.min(22, size * 0.22));
  const corner = (pos: object, borders: object) => <View style={[styles.abs, pos, { width: arm, height: arm, borderColor: color }, borders]} />;
  return (
    <View testID="target-brackets" pointerEvents="none" style={[styles.abs, { left: 0, top: 0, width: size, height: size }]}>
      {corner({ left: 0, top: 0 }, { borderLeftWidth: 2, borderTopWidth: 2 })}
      {corner({ right: 0, top: 0 }, { borderRightWidth: 2, borderTopWidth: 2 })}
      {corner({ left: 0, bottom: 0 }, { borderLeftWidth: 2, borderBottomWidth: 2 })}
      {corner({ right: 0, bottom: 0 }, { borderRightWidth: 2, borderBottomWidth: 2 })}
    </View>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
  center: { alignItems: 'center', justifyContent: 'center' },
  circle: { borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
