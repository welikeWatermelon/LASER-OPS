import type { StoryResultInput } from '../net/storyClient';
import { enemyCount, PLAYER_MAX_HP, type StageDef, starsFor } from './storyStages';

export type StoryRunState = {
  stageCode: string;
  /** 지금 웨이브 (0부터). 끝나면 waves.length */
  wave: number;
  /** 지금 웨이브에서 남은 적 */
  remainingInWave: number;
  hp: number;
  shots: number;
  hits: number;
  kills: number;
  status: 'PLAYING' | 'CLEARED' | 'FAILED';
};

/** 서버가 웨이브 하나를 이보다 빨리 깨면 의심으로 본다 (story.md) */
export const MIN_WAVE_MS = 3_000;
/** 웨이브가 시작되고 적이 나오기까지. 이 사이에 "웨이브 N" 안내를 보여준다 (MIN_WAVE_MS보다 0.5초 길게: 시계 오차가 있어도 정상 플레이가 의심받지 않게) */
export const WAVE_INTRO_MS = MIN_WAVE_MS + 500;
/** 서버가 받는 한 판 최대 시간 (story.md). 넘으면 결과를 내지 않는다 */
export const MAX_PLAY_MS = 2 * 60 * 60 * 1000;

/**
 * 스토리 스테이지 한 판의 기록. AR 화면은 발사·맞힘·처치·피격만 알려주고,
 * 웨이브 진행·클리어·실패·결과 제출 값은 여기서 정한다 (싱글은 앱이 판정. CLAUDE.md 원칙 1).
 * - 발사와 맞힘은 **shotId로** 센다. 판정 주체가 맞힘을 발사보다 먼저 알려줘도(LocalHitAuthority는 동기) 맞게 센다
 * - 시간은 밖에서 넣는다. 벽시계가 뒤로 가도 되게 단조 시계(performance.now 기준 등)를 쓰는 걸 권한다
 * React Native를 쓰지 않는다.
 */
export class StoryRun {
  private state: StoryRunState;
  private readonly waveDurations: number[] = [];
  private readonly shotIds = new Set<string>();
  private readonly hitShotIds = new Set<string>();
  private readonly killShotIds = new Set<string>();
  private waveStartedAt: number;
  private endedAt: number | null = null;

  constructor(
    readonly stage: StageDef,
    private readonly configVersion: number,
    private readonly weaponCode: string,
    private readonly startedAt: number,
  ) {
    this.waveStartedAt = startedAt;
    this.state = {
      stageCode: stage.code,
      wave: 0,
      remainingInWave: waveSize(stage, 0),
      hp: PLAYER_MAX_HP,
      shots: 0,
      hits: 0,
      kills: 0,
      status: 'PLAYING',
    };
  }

  get current(): StoryRunState {
    return this.state;
  }

  get totalEnemies() {
    return enemyCount(this.stage);
  }

  /** 지금 웨이브에 나와야 할 적 (적 생성기가 쓴다) */
  waveEnemies() {
    return this.stage.waves[this.state.wave]?.enemies ?? [];
  }

  /** 지금 웨이브의 적을 이때부터 내보낸다 (그 전에는 웨이브 안내) */
  waveReadyAt() {
    return this.waveStartedAt + WAVE_INTRO_MS;
  }

  fired(shotId: string) {
    this.countShot(shotId);
  }

  /** 적에게 맞힘. 쓰러뜨렸으면 killed */
  hit(shotId: string, killed: boolean, now: number) {
    if (this.state.status !== 'PLAYING') return;
    this.countShot(shotId);
    if (!this.hitShotIds.has(shotId)) {
      this.hitShotIds.add(shotId);
      this.state = { ...this.state, hits: this.state.hits + 1 };
    }
    if (!killed || this.killShotIds.has(shotId)) return;
    this.killShotIds.add(shotId);
    const remaining = this.state.remainingInWave - 1;
    this.state = { ...this.state, kills: this.state.kills + 1, remainingInWave: remaining };
    if (remaining > 0) return;
    // 웨이브를 깼다
    this.waveDurations.push(Math.max(0, now - this.waveStartedAt));
    this.waveStartedAt = now;
    const next = this.state.wave + 1;
    if (next >= this.stage.waves.length) {
      this.endedAt = now;
      this.state = { ...this.state, wave: next, remainingInWave: 0, status: 'CLEARED' };
    } else {
      this.state = { ...this.state, wave: next, remainingInWave: waveSize(this.stage, next) };
    }
  }

  /** 플레이어가 맞음 */
  damaged(amount: number, now: number) {
    if (this.state.status !== 'PLAYING') return;
    const hp = Math.max(0, this.state.hp - Math.max(0, amount));
    this.state = { ...this.state, hp };
    if (hp === 0) {
      this.endedAt = now;
      this.state = { ...this.state, status: 'FAILED' };
    }
  }

  /** 그만두기 (실패로 낸다) */
  quit(now: number) {
    if (this.state.status !== 'PLAYING') return;
    this.endedAt = now;
    this.state = { ...this.state, status: 'FAILED' };
  }

  /** 앱이 매긴 별 (서버 답이 오면 그 값으로 바꾼다) */
  localStars(): number {
    const { status, hp, shots, hits } = this.state;
    return starsFor(this.stage, { cleared: status === 'CLEARED', hpLeft: hp, maxHp: PLAYER_MAX_HP, shots, hits });
  }

  /** 끝났으면 서버에 낼 결과 (POST /story/results). 아직이거나 서버가 받지 않는 길이(2시간 초과)면 null */
  result(resultId: string): StoryResultInput | null {
    if (this.state.status === 'PLAYING' || this.endedAt === null) return null;
    const playMs = Math.max(1, this.endedAt - this.startedAt);
    if (playMs > MAX_PLAY_MS) return null;
    const { status, shots, hits, kills, hp } = this.state;
    return {
      resultId,
      configVersion: this.configVersion,
      stageCode: this.stage.code,
      weaponCode: this.weaponCode,
      cleared: status === 'CLEARED',
      playMs,
      shots,
      hits,
      kills,
      hpLeft: hp,
      maxHp: PLAYER_MAX_HP,
      waveDurationsMs: [...this.waveDurations],
    };
  }

  private countShot(shotId: string) {
    // 이미 센 발사면 끝난 뒤에 와도 상관없다. 처음 보는 발사는 판이 진행 중일 때만 센다
    if (this.shotIds.has(shotId) || this.state.status !== 'PLAYING') return;
    this.shotIds.add(shotId);
    this.state = { ...this.state, shots: this.state.shots + 1 };
  }
}

const waveSize = (stage: StageDef, wave: number) => stage.waves[wave]?.enemies.reduce((n, e) => n + e.count, 0) ?? 0;
