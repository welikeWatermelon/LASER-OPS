/**
 * 앱·서버 계약 타입. 기준 문서: docs/contracts/game-events.md
 * 모양을 바꿀 때는 서버 레포의 기준본을 먼저 고친다.
 */

export type ShotMeasurement = {
  /** 조준 방향과 대상 방향 사이 각도(도) */
  angleDeg: number;
  /** 대상까지 거리(m) */
  distanceM: number;
  /** 카메라에 사람이 잡혔는지. 싱글은 항상 false */
  personDetected: boolean;
};

/** 발사 (= WebSocket FIRE) */
export type ShotInput = {
  /** 앱이 만드는 UUID. 같은 발사가 두 번 처리되지 않게 하는 키 */
  shotId: string;
  /** 발사 시각 (epoch ms) */
  firedAt: number;
  weaponCode: string;
  measurement: ShotMeasurement;
  /** 싱글에서 각도 계산에 쓴 대상. 1:1에서는 보내지 않는다 */
  targetId?: string;
};

/** 명중 확정 (= WebSocket HIT). 빗나간 발사는 만들지 않는다 */
export type HitConfirmed = {
  shotId: string;
  targetId: string;
  damage: number;
  /** 깎인 뒤 남은 HP. 앱은 이 값을 그대로 반영한다 */
  remainingHp: number;
};
