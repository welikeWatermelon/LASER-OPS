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

/**
 * 스토리 스테이지 한 판의 기록. AR 화면은 발사·명중·처치·피격만 알려주고,
 * 웨이브 진행·클리어·실패·결과 제출 값은 여기서 정한다 (싱글은 앱이 판정. CLAUDE.md 원칙 1).
 * 시간은 밖에서 넣는다 (테스트를 위해). React Native를 쓰지 않는다.
 */
export class StoryRun {
  private state: StoryRunState;
  private readonly waveDurations: number[] = [];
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

  fired() {
    if (this.state.status !== 'PLAYING') return;
    this.state = { ...this.state, shots: this.state.shots + 1 };
  }

  /** 적에게 맞힘. 쓰러뜨렸으면 killed */
  hit(killed: boolean, now: number) {
    if (this.state.status !== 'PLAYING') return;
    this.state = { ...this.state, hits: Math.min(this.state.hits + 1, this.state.shots) };
    if (!killed) return;
    const remaining = this.state.remainingInWave - 1;
    this.state = { ...this.state, kills: this.state.kills + 1, remainingInWave: remaining };
    if (remaining > 0) return;
    // 웨이브를 깼다
    this.waveDurations.push(now - this.waveStartedAt);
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

  /** 끝났으면 서버에 낼 결과 (POST /story/results). 아직이면 null */
  result(resultId: string): StoryResultInput | null {
    if (this.state.status === 'PLAYING' || this.endedAt === null) return null;
    const { status, shots, hits, kills, hp } = this.state;
    return {
      resultId,
      configVersion: this.configVersion,
      stageCode: this.stage.code,
      weaponCode: this.weaponCode,
      cleared: status === 'CLEARED',
      playMs: Math.max(1, this.endedAt - this.startedAt),
      shots,
      hits,
      kills,
      hpLeft: hp,
      maxHp: PLAYER_MAX_HP,
      waveDurationsMs: [...this.waveDurations],
    };
  }
}

const waveSize = (stage: StageDef, wave: number) => stage.waves[wave]?.enemies.reduce((n, e) => n + e.count, 0) ?? 0;
