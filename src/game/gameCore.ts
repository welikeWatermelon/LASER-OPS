import type { HitConfirmed, ShotInput } from '../net/protocol';
import type { Aim } from './aim';
import type { HitAuthority } from './hitAuthority';
import type { Target, WeaponStats } from './types';

export type LastShot = {
  shotId: string;
  /** 쏠 때 대상이 없었으면 null */
  aim: Aim | null;
  hit: boolean;
};

export type GameState = {
  readonly targets: readonly Target[];
  readonly weapon: WeaponStats;
  readonly ammo: number;
  /** 장전이 끝나는 시각. 장전 중이 아니면 null (탄창을 다 쓰면 바로 장전을 시작한다) */
  readonly reloadingUntil: number | null;
  readonly lastFiredAt: number | null;
  readonly lastShot: LastShot | null;
};

/**
 * 게임 상태와 규칙. HP는 HitConfirmed를 받았을 때만 바뀐다.
 * 상태 객체는 바뀔 때마다 새로 만들어서 화면이 참조 비교로 갱신할 수 있다.
 */
export class GameCore {
  private state: GameState;
  private readonly listeners = new Set<() => void>();
  private authority: HitAuthority | null = null;

  constructor(
    weapon: WeaponStats,
    private readonly createShotId: () => string,
  ) {
    this.state = {
      targets: [],
      weapon,
      ammo: weapon.magazineSize,
      reloadingUntil: null,
      lastFiredAt: null,
      lastShot: null,
    };
  }

  /** 판정 주체를 연결한다. 반환값을 부르면 연결이 끊긴다 */
  connect(authority: HitAuthority): () => void {
    this.authority = authority;
    const unsubscribe = authority.onHit(this.applyHit);
    return () => {
      unsubscribe();
      if (this.authority === authority) this.authority = null;
    };
  }

  getState = (): GameState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  addTarget(target: Target): void {
    this.update({ targets: [...this.state.targets, target] });
  }

  /** 상태를 바꾸지 않는다 (렌더 중에 불러도 안전). 장전이 끝난 시각이 지났으면 찬 탄창으로 본다 */
  canFire(now: number): boolean {
    const { ammo, lastFiredAt, weapon, reloadingUntil } = this.state;
    const reloaded = reloadingUntil !== null && now >= reloadingUntil;
    if ((reloadingUntil !== null && !reloaded) || (!reloaded && ammo <= 0)) return false;
    return lastFiredAt === null || now - lastFiredAt >= 60_000 / weapon.rpm;
  }

  /** 발사했으면 true. 연사 속도 초과나 탄창 0이면 아무 일도 하지 않고 false */
  fire(aim: Aim | null, now: number): boolean {
    if (!this.canFire(now)) return false;
    this.settleReload(now);

    const shotId = this.createShotId();
    const ammo = this.state.ammo - 1;
    this.update({
      ammo,
      // 마지막 한 발을 쏘면 바로 장전
      reloadingUntil: ammo === 0 ? now + this.state.weapon.reloadMs : null,
      lastFiredAt: now,
      lastShot: { shotId, aim, hit: false },
    });

    // 잴 대상이 없으면 판정할 것도 없다. 탄약만 쓴다
    if (aim) {
      const shot: ShotInput = {
        shotId,
        firedAt: now,
        weaponCode: this.state.weapon.code,
        ...aim,
      };
      this.authority?.submit(shot);
    }
    return true;
  }

  /** 수동 장전 (GAME-03). 탄창이 가득이거나 이미 장전 중이면 false */
  reload(now: number): boolean {
    this.settleReload(now);
    const { ammo, weapon, reloadingUntil } = this.state;
    if (reloadingUntil !== null || ammo >= weapon.magazineSize) return false;
    this.update({ reloadingUntil: now + weapon.reloadMs });
    return true;
  }

  /** 장전이 끝났으면 탄창을 채운다. 화면이 주기적으로 불러 HUD를 맞춘다 */
  settleReload(now: number): void {
    const { reloadingUntil, weapon } = this.state;
    if (reloadingUntil !== null && now >= reloadingUntil) this.update({ ammo: weapon.magazineSize, reloadingUntil: null });
  }

  private applyHit = (hit: HitConfirmed): void => {
    const { targets, lastShot } = this.state;
    this.update({
      targets: targets
        .map((target) => (target.id === hit.targetId ? { ...target, hp: hit.remainingHp } : target))
        .filter((target) => target.hp > 0),
      lastShot: lastShot?.shotId === hit.shotId ? { ...lastShot, hit: true } : lastShot,
    });
  };

  private update(patch: Partial<GameState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }
}
