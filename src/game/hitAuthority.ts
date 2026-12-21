import type { HitConfirmed, ShotInput } from '../net/protocol';
import { isWithinHitCone } from './aim';
import type { Target, WeaponStats } from './types';

export type HitListener = (hit: HitConfirmed) => void;

/**
 * 명중을 확정하는 쪽. 싱글은 폰(LocalHitAuthority), 1:1은 서버가 맡는다.
 * 서버 판정은 늦게 오므로 결과는 반환값이 아니라 onHit으로만 전달한다.
 */
export interface HitAuthority {
  submit(shot: ShotInput): void;
  /** 반환값을 부르면 구독이 끝난다 */
  onHit(listener: HitListener): () => void;
}

export class LocalHitAuthority implements HitAuthority {
  private readonly listeners = new Set<HitListener>();

  constructor(
    private readonly findTarget: (id: string) => Target | undefined,
    private readonly findWeapon: (code: string) => WeaponStats | undefined,
  ) {}

  submit(shot: ShotInput): void {
    const target = shot.targetId === undefined ? undefined : this.findTarget(shot.targetId);
    const weapon = this.findWeapon(shot.weaponCode);
    if (!target || !weapon) return;

    const { angleDeg, distanceM } = shot.measurement;
    if (!isWithinHitCone(angleDeg, distanceM, target.radius)) return;

    const remainingHp = Math.max(0, target.hp - weapon.damage);
    const hit: HitConfirmed = {
      shotId: shot.shotId,
      targetId: target.id,
      damage: target.hp - remainingHp,
      remainingHp,
    };
    this.listeners.forEach((listener) => listener(hit));
  }

  onHit(listener: HitListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
