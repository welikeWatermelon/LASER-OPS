import type { HitConfirmed, HitMessage, ShotInput } from '../net/protocol';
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

/**
 * 1:1 판정 주체. 발사는 서버로 보내고(FIRE), 서버가 확정한 명중(HIT)만 HitConfirmed로 넘긴다.
 * 게임 코어는 싱글과 똑같이 onHit만 본다. 상대를 맞힌 것은 targetId 'opponent', 내가 맞은 것은 'me'.
 */
export class ServerHitAuthority implements HitAuthority {
  private readonly listeners = new Set<HitListener>();

  /**
   * @param send 발사를 서버로 보낸다 (연결이 없으면 false)
   * @param toServerTime 앱 시각 → 서버 시각 (realtime.md 시계 맞추기)
   */
  constructor(
    private readonly send: (shot: ShotInput) => boolean,
    private readonly toServerTime: (local: number) => number,
  ) {}

  /** 보냈으면 true. 연결이 없거나 경기를 모르면 false (그 발사는 없던 걸로 한다) */
  submit(shot: ShotInput): boolean {
    // 1:1은 상대가 한 명이라 targetId를 보내지 않는다 (game-events.md)
    const { targetId: _ignored, ...rest } = shot;
    return this.send({ ...rest, firedAt: this.toServerTime(shot.firedAt) });
  }

  /** 서버 HIT을 받았을 때 부른다 */
  receive(hit: HitMessage): void {
    const confirmed: HitConfirmed = {
      shotId: hit.shotId,
      targetId: hit.target === 'OPPONENT' ? 'opponent' : 'me',
      damage: hit.damage,
      remainingHp: hit.remainingHp,
    };
    this.listeners.forEach((listener) => listener(confirmed));
  }

  onHit(listener: HitListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
