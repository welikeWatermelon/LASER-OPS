import type { MatchWeapon } from '../net/protocol';

export type TriggerState = {
  ammo: number;
  /** 장전이 끝나는 시각 (앱 시계). 장전 중이 아니면 null */
  reloadingUntil: number | null;
  lastFiredAt: number | null;
};

/**
 * 1:1 방아쇠. 연사 속도·탄창·장전을 앱에서 먼저 막는다 (CLAUDE.md: 연사 속도 제한은 코어에서. 서버도 따로 검사).
 * 무기 값은 서버가 MATCH_START로 내려준 것만 쓴다. 판이 새로 시작하면 탄창을 채운다.
 * React Native를 쓰지 않는다.
 */
export class DuelTrigger {
  private state: TriggerState;

  constructor(private readonly weapon: MatchWeapon) {
    this.state = { ammo: weapon.magazineSize, reloadingUntil: null, lastFiredAt: null };
  }

  /** 지금 상태 (장전이 끝났으면 탄창이 찬 상태로 보여준다) */
  read(now: number): TriggerState {
    this.settle(now);
    return { ...this.state };
  }

  canFire(now: number): boolean {
    this.settle(now);
    const { ammo, reloadingUntil, lastFiredAt } = this.state;
    if (reloadingUntil !== null || ammo <= 0) return false;
    return lastFiredAt === null || now - lastFiredAt >= 60_000 / this.weapon.rpm;
  }

  /** 쐈으면 true. 마지막 한 발을 쏘면 바로 장전을 시작한다 */
  pull(now: number): boolean {
    if (!this.canFire(now)) return false;
    const ammo = this.state.ammo - 1;
    this.state = {
      ammo,
      lastFiredAt: now,
      reloadingUntil: ammo === 0 ? now + this.weapon.reloadMs : null,
    };
    return true;
  }

  /** 수동 장전. 탄창이 가득이거나 이미 장전 중이면 false */
  reload(now: number): boolean {
    this.settle(now);
    if (this.state.reloadingUntil !== null || this.state.ammo >= this.weapon.magazineSize) return false;
    this.state = { ...this.state, reloadingUntil: now + this.weapon.reloadMs };
    return true;
  }

  /** 새 판: 탄창을 채운다 */
  reset(): void {
    this.state = { ammo: this.weapon.magazineSize, reloadingUntil: null, lastFiredAt: null };
  }

  private settle(now: number) {
    if (this.state.reloadingUntil !== null && now >= this.state.reloadingUntil) {
      this.state = { ...this.state, ammo: this.weapon.magazineSize, reloadingUntil: null };
    }
  }
}
