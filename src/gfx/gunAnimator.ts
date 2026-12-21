/**
 * 1인칭 총 애니메이션 고르기 (dev/orders/002 GFX-02). 게임 코어 상태 → 지금 틀 클립 하나.
 * ViroReact도 같은 GLB를 쓸 수 있게 "한 번에 클립 하나, 블렌딩 없음"을 전제로 한다.
 * 그리는 쪽(GunViewmodel)은 이 명령대로 클립을 바꿔 끼우기만 한다. React Native·three를 쓰지 않는다.
 */
export const GUN_CLIPS = ['Idle', 'Fire', 'FireEmpty', 'Reload', 'ReloadEmpty', 'AimIn', 'AimOut'] as const;
export type GunClip = (typeof GUN_CLIPS)[number];

export type GunAnimInput = {
  now: number;
  /** 지금 탄창 (발사 직후 값) */
  ammo: number;
  /** 장전이 끝나는 시각. 장전 중이 아니면 null */
  reloadingUntil: number | null;
  /** 마지막으로 쏜 시각 */
  lastFiredAt: number | null;
  /** 무기 연사 간격(ms) = 60000 / rpm */
  shotIntervalMs: number;
  aiming: boolean;
};

export type GunAnimCommand = {
  clip: GunClip;
  /** 이 클립을 시작한 시각 */
  startedAt: number;
  /** 재생 속도. 장전은 클립 길이가 아니라 무기 장전 시간(서버 설정)에 맞춘다 */
  timeScale: number;
  /** Idle만 반복, 나머지는 끝 프레임에서 멈춘다 */
  loop: boolean;
  /** 정조준 자세를 코드로 더할지 (AimIn이 끝난 뒤 Idle·Fire 동안) */
  aimHold: boolean;
  /** 클립을 새로 시작할 때마다 바뀐다 (같은 클립을 다시 틀어야 할 때 구분) */
  key: number;
};

export class GunAnimator {
  private cmd: GunAnimCommand;
  private seenFiredAt: number | null = null;
  private reloadFor: number | null = null;
  private wasAiming = false;
  private nextKey = 1;

  /**
   * @param durationsMs 클립 길이 (GLB에서 읽음, ms). 없는 클립은 Idle로 대신한다
   * @param firedAt 만들 때 이미 있던 마지막 발사 시각. 모델이 늦게 읽혀도 예전 발사로 Fire를 틀지 않게
   */
  constructor(
    private readonly durationsMs: Partial<Record<GunClip, number>>,
    now = 0,
    firedAt: number | null = null,
  ) {
    this.cmd = { clip: 'Idle', startedAt: now, timeScale: 1, loop: true, aimHold: false, key: 0 };
    this.seenFiredAt = firedAt;
  }

  get current(): GunAnimCommand {
    return this.cmd;
  }

  update(input: GunAnimInput): GunAnimCommand {
    const { now, ammo, reloadingUntil, lastFiredAt, aiming } = input;
    const reloading = reloadingUntil !== null && now < reloadingUntil;
    const newShot = lastFiredAt !== null && lastFiredAt !== this.seenFiredAt;
    if (newShot) this.seenFiredAt = lastFiredAt;
    const aimChanged = aiming !== this.wasAiming;
    this.wasAiming = aiming;

    // 1) 발사: 마지막 한 발이면 FireEmpty (슬라이드가 열린 채로). 연사가 클립보다 빠르면 빨리 돌린다
    if (newShot) {
      const clip: GunClip = ammo === 0 ? 'FireEmpty' : 'Fire';
      const dur = this.durationOf(clip);
      const timeScale = dur > 0 && clip === 'Fire' ? Math.max(1, dur / Math.max(1, input.shotIntervalMs)) : 1;
      return this.start(clip, lastFiredAt!, timeScale, false, aiming);
    }

    // 2) 장전: 빈 탄창이면 ReloadEmpty. 클립 길이를 남은 장전 시간에 맞춘다 (FireEmpty가 끝난 뒤 시작)
    if (reloading) {
      const fireEmptyPlaying = this.cmd.clip === 'FireEmpty' && !this.finished(now);
      // 이번 장전을 이미 시작했는지는 장전 끝 시각으로만 본다 (클립이 없어 Idle로 대신 틀었어도 매 프레임 다시 시작하지 않게)
      const reloadPlaying = this.reloadFor === reloadingUntil;
      if (!fireEmptyPlaying && !reloadPlaying) {
        const clip: GunClip = ammo === 0 ? 'ReloadEmpty' : 'Reload';
        const dur = this.durationOf(clip);
        this.reloadFor = reloadingUntil;
        return this.start(clip, now, dur > 0 ? dur / Math.max(100, reloadingUntil! - now) : 1, false, false);
      }
      return this.cmd;
    }

    // 3) 정조준 켜고 끄기
    if (aimChanged) {
      const clip: GunClip = aiming ? 'AimIn' : 'AimOut';
      // 반대쪽 클립이 아직 도는 중이면 그만큼 간 자리에서 시작한다 (AimIn 절반에서 떼면 AimOut도 절반부터)
      const opposite: GunClip = aiming ? 'AimOut' : 'AimIn';
      let startedAt = now;
      if (this.cmd.clip === opposite && !this.finished(now)) {
        const done = Math.min(1, (now - this.cmd.startedAt) / Math.max(1, this.durationOf(opposite)));
        startedAt = now - (1 - done) * this.durationOf(clip);
      }
      return this.start(clip, startedAt, 1, false, false);
    }

    // 4) 한 번 도는 클립이 끝났으면 Idle (정조준 중이면 정조준 자세로)
    if (!this.cmd.loop && this.finished(now)) return this.start('Idle', now, 1, true, aiming);
    // 장전이 일찍 끝났거나(취소) 정조준 상태가 바뀌어 Idle의 자세가 달라야 할 때
    if (this.cmd.clip === 'Idle' && this.cmd.aimHold !== aiming) return this.start('Idle', now, 1, true, aiming);
    return this.cmd;
  }

  private durationOf(clip: GunClip) {
    return this.durationsMs[clip] ?? 0;
  }

  private finished(now: number) {
    const dur = this.durationOf(this.cmd.clip);
    return now - this.cmd.startedAt >= dur / this.cmd.timeScale;
  }

  private start(clip: GunClip, startedAt: number, timeScale: number, loop: boolean, aimHold: boolean): GunAnimCommand {
    // 에셋에 없는 클립은 Idle로 (검사 스크립트가 막지만 혹시 몰라)
    const usable: GunClip = this.durationsMs[clip] !== undefined ? clip : 'Idle';
    this.cmd = { clip: usable, startedAt, timeScale, loop: usable === 'Idle' ? true : loop, aimHold, key: this.nextKey++ };
    return this.cmd;
  }
}
