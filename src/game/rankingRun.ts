import type { RankingRunInput } from '../net/rankingClient';
import { PLAYER_MAX_HP } from './storyStages';
import { WAVE_INTRO_MS } from './storyRun';

/** 서버가 받는 한 판 최대 시간 (ranking.md: 6시간) */
export const MAX_RANKING_PLAY_MS = 6 * 60 * 60 * 1000;

/**
 * 웨이브 n(1부터)에 나오는 적 수. **기획 확정 전 임시 값**이다 (1웨이브 3마리, 두 웨이브마다 1마리씩 늘어남).
 * 정해지면 게임 설정(game_configs)으로 옮기고, 서버 검사도 실제 적 수로 바꾼다 (ranking.md "웨이브와 처치")
 */
export const rankingWaveSize = (wave: number) => 3 + Math.floor((wave - 1) / 2);

/** 점수 (서버는 아직 점수를 검사·정렬에 쓰지 않는다): 처치 100점 + 깬 웨이브 500점 */
export const rankingScore = (kills: number, bestWave: number) => kills * 100 + bestWave * 500;

export type RankingRunState = {
  /** 지금 하는 웨이브 (1부터) */
  wave: number;
  remainingInWave: number;
  /** 끝까지 깬 웨이브 수 */
  bestWave: number;
  hp: number;
  shots: number;
  kills: number;
  status: 'PLAYING' | 'ENDED';
};

/**
 * 랭킹 모드(무한 웨이브) 한 판의 기록 (SGL-03). 쓰러지거나 그만둘 때까지 웨이브가 이어진다.
 * 발사는 shotId로 센다 (StoryRun과 같은 이유). 시간은 밖에서 넣는다. React Native를 쓰지 않는다.
 */
export class RankingRun {
  private state: RankingRunState;
  private readonly waveDurations: number[] = [];
  private readonly shotIds = new Set<string>();
  private readonly killShotIds = new Set<string>();
  private waveStartedAt: number;
  private endedAt: number | null = null;

  constructor(
    private readonly configVersion: number,
    private readonly weaponCode: string,
    private readonly startedAt: number,
  ) {
    this.waveStartedAt = startedAt;
    this.state = { wave: 1, remainingInWave: rankingWaveSize(1), bestWave: 0, hp: PLAYER_MAX_HP, shots: 0, kills: 0, status: 'PLAYING' };
  }

  get current(): RankingRunState {
    return this.state;
  }

  /** 지금 웨이브의 적을 이때부터 내보낸다 */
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
    // 같은 발사로 두 번 처치되지 않는다
    if (!killed || this.killShotIds.has(shotId)) return;
    this.killShotIds.add(shotId);
    const remaining = this.state.remainingInWave - 1;
    this.state = { ...this.state, kills: this.state.kills + 1, remainingInWave: remaining };
    if (remaining > 0) return;
    this.waveDurations.push(Math.max(0, now - this.waveStartedAt));
    this.waveStartedAt = now;
    const next = this.state.wave + 1;
    this.state = { ...this.state, bestWave: this.state.wave, wave: next, remainingInWave: rankingWaveSize(next) };
  }

  damaged(amount: number, now: number) {
    if (this.state.status !== 'PLAYING') return;
    const hp = Math.max(0, this.state.hp - Math.max(0, amount));
    this.state = { ...this.state, hp };
    if (hp === 0) this.end(now);
  }

  quit(now: number) {
    if (this.state.status === 'PLAYING') this.end(now);
  }

  /** 끝났으면 서버에 낼 기록 (POST /ranking/runs). 아직이거나 6시간을 넘으면 null */
  result(runId: string): RankingRunInput | null {
    if (this.state.status !== 'ENDED' || this.endedAt === null) return null;
    const playMs = Math.max(1, this.endedAt - this.startedAt);
    if (playMs > MAX_RANKING_PLAY_MS) return null;
    const { bestWave, shots, kills } = this.state;
    return {
      runId,
      configVersion: this.configVersion,
      weaponCode: this.weaponCode,
      bestWave,
      score: rankingScore(kills, bestWave),
      playMs,
      shots,
      kills,
      waveDurationsMs: [...this.waveDurations],
    };
  }

  private end(now: number) {
    this.endedAt = now;
    this.state = { ...this.state, status: 'ENDED' };
  }

  private countShot(shotId: string) {
    if (this.shotIds.has(shotId) || this.state.status !== 'PLAYING') return;
    this.shotIds.add(shotId);
    this.state = { ...this.state, shots: this.state.shots + 1 };
  }
}
