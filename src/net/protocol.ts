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

/* ---------- 1:1 경기 메시지 (docs/contracts/realtime.md "경기 진행") ---------- */

/** 받는 사람 기준 편 */
export type Side = 'ME' | 'OPPONENT' | 'DRAW';
export type Pair = { me: number; opponent: number };
export type MatchEndReason = 'KO' | 'TIME' | 'FORFEIT' | 'DISCONNECT';
export type ShotRejectReason = 'ROUND_NOT_ACTIVE' | 'NOT_A_PLAYER' | 'DUPLICATE' | 'WRONG_WEAPON' | 'TOO_FAST' | 'RELOADING' | 'BAD_TIME';
export type MatchWeapon = { damage: number; rpm: number; magazineSize: number; reloadMs: number };
export type SideInfo = { nickname: string; weaponCode: string };

export type MatchStartMessage = {
  type: 'MATCH_START';
  matchId: string;
  code: string;
  bestOf: number;
  roundSeconds: number;
  playerHp: number;
  wager: string;
  evenFooting: boolean;
  me: SideInfo;
  opponent: SideInfo;
  weapon: MatchWeapon;
};

export type RoundStartMessage = {
  type: 'ROUND_START';
  matchId: string;
  round: number;
  serverTime: number;
  startsAt: number;
  endsAt: number;
  hp: Pair;
  score: Pair;
};

export type HitMessage = {
  type: 'HIT';
  matchId: string;
  round: number;
  shotId: string;
  target: 'ME' | 'OPPONENT';
  damage: number;
  remainingHp: number;
};

export type ShotRejectedMessage = { type: 'SHOT_REJECTED'; matchId: string; shotId: string; reason: ShotRejectReason };

export type RoundEndMessage = { type: 'ROUND_END'; matchId: string; round: number; winner: Side; reason: MatchEndReason; score: Pair };

export type MatchEndMessage = {
  type: 'MATCH_END';
  matchId: string;
  winner: Side;
  reason: MatchEndReason;
  score: Pair;
  wager: string;
  stats: { me: { shots: number; hits: number }; opponent: { shots: number; hits: number } };
};

export type OpponentConnectionMessage = {
  type: 'OPPONENT_DISCONNECTED' | 'OPPONENT_RECONNECTED';
  matchId: string;
  graceMs: number | null;
  lossAt: number | null;
};

export type MatchPhase = 'COUNTDOWN' | 'LIVE' | 'BREAK' | 'FINISHED';

export type MatchStateMessage = Omit<MatchStartMessage, 'type'> & {
  type: 'MATCH_STATE';
  phase: MatchPhase;
  round: number;
  serverTime: number;
  startsAt: number;
  endsAt: number;
  nextRoundAt: number | null;
  hp: Pair;
  score: Pair;
  opponentConnected: boolean;
  opponentLossAt: number | null;
};

/** 결과 저장 끝: 둘의 전적(받는 사람 기준, 이번 경기 포함)과 공유 링크 */
export type MatchSavedMessage = {
  type: 'MATCH_SAVED';
  matchId: string;
  headToHead: { wins: number; losses: number; draws: number };
  shareUrl: string | null;
};

export type MatchMessage =
  | MatchSavedMessage
  | MatchStartMessage
  | RoundStartMessage
  | HitMessage
  | ShotRejectedMessage
  | RoundEndMessage
  | MatchEndMessage
  | OpponentConnectionMessage
  | MatchStateMessage;
