import type { RankingKill, RankingRunInput } from '../net/rankingClient';
import type { EnemyStats } from './types';

/**
 * 랭킹 모드 규칙 (SGL-03, ranking.md "게임 규칙"): 60초 타임어택, 점수 = 적 종류별 점수 + 연속 처치 콤보.
 * 서버(TimeAttack.kt)가 같은 계산으로 점수를 다시 매긴다. 한쪽만 바꾸면 모든 기록이 의심 기록이 된다.
 */
export const TIME_LIMIT_MS = 60_000;
/** 시작 전 3·2·1 */
export const COUNTDOWN_MS = 3_000;
/** 직전 처치 뒤 이 시간 안에 또 잡으면 콤보가 이어진다 (정확히 3초도 이어짐) */
export const COMBO_WINDOW_MS = 3_000;
export const COMBO_STEP_PERCENT = 10;
export const COMBO_MAX_STEPS = 10;
/** 맞으면 이 시간 동안 못 쏜다 */
export const STUN_MS = 1_000;
/** 경직이 풀린 뒤 이 시간 동안은 다시 경직되지 않는다 (여러 마리에게 번갈아 맞아 계속 묶이는 것 방지) */
export const STUN_GRACE_MS = 500;
/**
 * 이 설정 버전부터 랭킹에 오른다 (서버 TimeAttack.SEASON_MIN_CONFIG_VERSION, ranking.md "점수 비교 가능성과 시즌"). 시즌 2는 v4(P17 권총 17발)부터.
 * 더 낮은 설정(앱 내장 기본값 0 포함)으로 한 판도 서버에 내지만 순위에는 안 나온다
 */
export const RANKING_SEASON_MIN_CONFIG_VERSION = 4;
/** 적에 points가 없을 때 (game-config.md) */
export const DEFAULT_POINTS = 100;

/** 콤보 c(1부터)일 때 처치 한 번 점수 */
export const killPoints = (points: number, combo: number) =>
  Math.floor((points * (100 + COMBO_STEP_PERCENT * Math.min(combo - 1, COMBO_MAX_STEPS))) / 100);

/** 콤보 c일 때 보너스 % */
export const comboBonusPercent = (combo: number) => COMBO_STEP_PERCENT * Math.min(Math.max(combo, 1) - 1, COMBO_MAX_STEPS);

/**
 * 랭킹에 나올 적 하나를 rankingWeight 비율로 고른다 (game-config.md: 없으면 1, 0이면 안 나옴).
 * @param roll 0 이상 1 미만 난수
 */
export function pickRankingEnemy(enemies: readonly EnemyStats[], roll: number): string {
  const pool = enemies.filter((e) => (e.rankingWeight ?? 1) > 0);
  const total = pool.reduce((sum, e) => sum + (e.rankingWeight ?? 1), 0);
  let target = roll * total;
  for (const e of pool) {
    target -= e.rankingWeight ?? 1;
    if (target < 0) return e.code;
  }
  return (pool[pool.length - 1] ?? enemies[0]).code;
}

/** 처치 목록으로 점수·콤보 계산 (서버와 같음). 모르는 적이 있으면 null */
export function timeAttackTally(kills: readonly RankingKill[], enemies: readonly EnemyStats[]): { score: number; combo: number; bestCombo: number } | null {
  let score = 0;
  let combo = 0;
  let bestCombo = 0;
  let lastAt: number | null = null;
  for (const kill of kills) {
    const enemy = enemies.find((e) => e.code === kill.enemyCode);
    if (!enemy) return null;
    combo = lastAt !== null && kill.atMs - lastAt <= COMBO_WINDOW_MS ? combo + 1 : 1;
    bestCombo = Math.max(bestCombo, combo);
    lastAt = kill.atMs;
    score += killPoints(enemy.points ?? DEFAULT_POINTS, combo);
  }
  return { score, combo, bestCombo };
}

/** 처치 목록으로 점수 계산 (서버와 같음). 모르는 적이 있으면 null */
export const timeAttackScore = (kills: readonly RankingKill[], enemies: readonly EnemyStats[]) => timeAttackTally(kills, enemies)?.score ?? null;

export type TimeAttackState = {
  status: 'COUNTDOWN' | 'PLAYING' | 'ENDED';
  /** 전투 화면 공용 모양 (BattleRun). 타임어택은 웨이브가 하나 */
  wave: number;
  score: number;
  combo: number;
  bestCombo: number;
  shots: number;
  hits: number;
  kills: number;
  /** 경직이 풀리는 시각. 경직 중이 아니면 null */
  stunnedUntil: number | null;
};

/**
 * 랭킹 타임어택 한 판의 기록. 카운트다운 3초 뒤 60초.
 * 시간이 다 돼야 끝나고(ENDED), 중간에 그만두면 기록을 내지 않는다(quit → result null).
 * 시간은 밖에서 넣는다. React Native를 쓰지 않는다.
 */
export class TimeAttackRun {
  private state: TimeAttackState;
  private readonly killList: RankingKill[] = [];
  private readonly shotIds = new Set<string>();
  private readonly hitShotIds = new Set<string>();
  private readonly killShotIds = new Set<string>();
  private lastKillAt: number | null = null;
  /** 이 시각 전에는 다시 경직되지 않는다 */
  private stunImmuneUntil = 0;
  private quitted = false;
  /** 카운트다운이 끝나 시간이 흐르기 시작하는 시각 */
  readonly playStartsAt: number;

  constructor(
    private readonly configVersion: number,
    private readonly weaponCode: string,
    private readonly enemies: readonly EnemyStats[],
    createdAt: number,
  ) {
    this.playStartsAt = createdAt + COUNTDOWN_MS;
    this.state = { status: 'COUNTDOWN', wave: 1, score: 0, combo: 0, bestCombo: 0, shots: 0, hits: 0, kills: 0, stunnedUntil: null };
  }

  get current(): TimeAttackState {
    return this.state;
  }

  get endsAt() {
    return this.playStartsAt + TIME_LIMIT_MS;
  }

  /** 적은 카운트다운이 끝나면 나온다 */
  waveReadyAt() {
    return this.playStartsAt;
  }

  /** 남은 시간(ms). 카운트다운 중에는 60초 */
  remainingMs(now: number) {
    return Math.max(0, Math.min(TIME_LIMIT_MS, this.endsAt - now));
  }

  /** 지금 콤보가 이어질 수 있는 남은 시간 (표시용). 없으면 0 */
  comboRemainingMs(now: number) {
    return this.lastKillAt === null ? 0 : Math.max(0, this.lastKillAt + COMBO_WINDOW_MS - now);
  }

  /** 시간 흐름: 카운트다운 → 진행 → 끝 */
  tick(now: number) {
    if (this.state.status === 'ENDED') return;
    if (now >= this.endsAt) this.state = { ...this.state, status: 'ENDED' };
    else if (now >= this.playStartsAt && this.state.status === 'COUNTDOWN') this.state = { ...this.state, status: 'PLAYING' };
    if (this.state.stunnedUntil !== null && now >= this.state.stunnedUntil) this.state = { ...this.state, stunnedUntil: null };
    // 콤보가 끊겼으면 표시도 0으로 (정확히 3초는 아직 이어진다)
    if (this.state.combo > 0 && this.lastKillAt !== null && now > this.lastKillAt + COMBO_WINDOW_MS) this.state = { ...this.state, combo: 0 };
  }

  canFire(now: number) {
    return this.state.status === 'PLAYING' && now < this.endsAt && (this.state.stunnedUntil === null || now >= this.state.stunnedUntil);
  }

  fired(shotId: string) {
    if (this.state.status !== 'PLAYING' || this.shotIds.has(shotId)) return;
    this.shotIds.add(shotId);
    this.state = { ...this.state, shots: this.state.shots + 1 };
  }

  /** 맞힘. 쓰러뜨렸으면 killed와 그 적 코드 */
  hit(shotId: string, killed: boolean, now: number, enemyCode?: string) {
    if (this.state.status !== 'PLAYING' || now > this.endsAt) return;
    this.fired(shotId);
    if (!this.hitShotIds.has(shotId)) {
      this.hitShotIds.add(shotId);
      this.state = { ...this.state, hits: this.state.hits + 1 };
    }
    if (!killed || !enemyCode || this.killShotIds.has(shotId)) return;
    this.killShotIds.add(shotId);
    // 소수 ms 시계여도 올림이면 "그 시각까지 쏠 수 있는 수" 검사에 안전하다 (처치가 실제보다 이르게 기록되지 않음)
    const atMs = Math.min(TIME_LIMIT_MS, Math.max(0, Math.ceil(now - this.playStartsAt)));
    this.lastKillAt = now;
    this.killList.push({ atMs, enemyCode });
    // 점수·콤보는 처치 목록으로 다시 계산해 서버와 똑같이 맞춘다
    const tally = timeAttackTally(this.killList, this.enemies);
    if (!tally) {
      this.killList.pop();
      return;
    }
    this.state = { ...this.state, kills: this.state.kills + 1, ...tally };
  }

  /** 맞음: 1초 경직 (HP·게임 오버 없음). 경직 중이거나 풀린 직후 0.5초 안에 맞으면 늘어나지 않는다 */
  damaged(_amount: number, now: number): boolean {
    if (this.state.status !== 'PLAYING' || now < this.stunImmuneUntil) return false;
    this.state = { ...this.state, stunnedUntil: now + STUN_MS };
    this.stunImmuneUntil = now + STUN_MS + STUN_GRACE_MS;
    return true;
  }

  /** 그만두기: 바로 끝내고 기록은 내지 않는다 */
  quit(_now: number) {
    if (this.state.status === 'ENDED') return;
    this.quitted = true;
    this.state = { ...this.state, status: 'ENDED' };
  }

  get abandoned() {
    return this.quitted;
  }

  /** 시간이 다 돼서 끝났으면 서버에 낼 기록 (POST /ranking/runs). 그만뒀거나 아직이면 null */
  result(runId: string): RankingRunInput | null {
    if (this.state.status !== 'ENDED' || this.quitted) return null;
    const { score, shots, hits } = this.state;
    return { runId, configVersion: this.configVersion, weaponCode: this.weaponCode, score, shots, hits, kills: [...this.killList] };
  }
}
