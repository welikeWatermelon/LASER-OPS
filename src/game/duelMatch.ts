import type {
  MatchEndMessage,
  MatchMessage,
  MatchSavedMessage,
  MatchWeapon,
  Pair,
  RoundEndMessage,
  ShotRejectReason,
  SideInfo,
} from '../net/protocol';

/**
 * 1:1 경기 화면 상태. **서버가 보낸 메시지로만 바뀐다** (명중·HP·점수·승패는 서버가 확정. CLAUDE.md 원칙 1).
 * 시각은 앱 시계로 바꿔 둔다: 서버 시각 - clockOffsetMs = 앱 시각.
 * React Native를 쓰지 않는다 (jest로 테스트, 1:1에서 그대로 쓴다).
 */
export type DuelMatchView = {
  matchId: string | null;
  info: {
    bestOf: number;
    roundSeconds: number;
    playerHp: number;
    wager: string;
    evenFooting: boolean;
    me: SideInfo;
    opponent: SideInfo;
    weapon: MatchWeapon;
  } | null;
  /** 판 번호 (아직 시작 전이면 0) */
  round: number;
  /** 앱 시계 기준 이번 판 시작·끝, 쉬는 시간이면 다음 판 카운트다운 시작 */
  startsAt: number;
  endsAt: number;
  nextRoundAt: number | null;
  /** 판이 진행 중인지 (카운트다운 포함). false면 쉬는 시간이거나 끝 */
  roundOpen: boolean;
  hp: Pair;
  score: Pair;
  opponentConnected: boolean;
  /** 상대가 끊겨 있으면, 이때(앱 시계)까지 안 돌아올 때 내가 이 판을 이긴다 */
  opponentLossAt: number | null;
  lastRoundEnd: RoundEndMessage | null;
  result: MatchEndMessage | null;
  /** 결과 저장이 끝나면 온다 (둘의 전적, 공유 링크) */
  saved: MatchSavedMessage | null;
  lastRejection: { shotId: string; reason: ShotRejectReason } | null;
  /** 서버 시계 - 앱 시계 (ms) */
  clockOffsetMs: number;
};

export const EMPTY_MATCH: DuelMatchView = {
  matchId: null,
  info: null,
  round: 0,
  startsAt: 0,
  endsAt: 0,
  nextRoundAt: null,
  roundOpen: false,
  hp: { me: 0, opponent: 0 },
  score: { me: 0, opponent: 0 },
  opponentConnected: true,
  opponentLossAt: null,
  lastRoundEnd: null,
  result: null,
  saved: null,
  lastRejection: null,
  clockOffsetMs: 0,
};

export type MatchPhaseView = 'WAITING' | 'COUNTDOWN' | 'LIVE' | 'BREAK' | 'FINISHED';

/** 지금(앱 시계) 단계 */
export function phaseAt(view: DuelMatchView, now: number): MatchPhaseView {
  if (view.result) return 'FINISHED';
  if (view.round === 0) return 'WAITING';
  if (!view.roundOpen) return 'BREAK';
  if (now < view.startsAt) return 'COUNTDOWN';
  return 'LIVE';
}

/** 앱 시각 → 서버 시각 (발사의 firedAt에 쓴다. realtime.md 시계 맞추기) */
export const toServerTime = (view: DuelMatchView, local: number) => Math.round(local + view.clockOffsetMs);

/**
 * 서버 메시지 하나를 반영한다. [receivedAt]은 앱 시계로 받은 시각.
 * 다른 경기의 메시지는 버린다 (새 경기를 알리는 MATCH_START·MATCH_STATE는 받는다).
 */
export function reduceMatch(view: DuelMatchView, message: MatchMessage, receivedAt: number): DuelMatchView {
  const opens = message.type === 'MATCH_START' || message.type === 'MATCH_STATE';
  if (view.matchId && message.matchId !== view.matchId && !opens) return view;

  switch (message.type) {
    case 'MATCH_START': {
      const { type: _t, matchId, code: _c, ...info } = message;
      return { ...EMPTY_MATCH, matchId, info, hp: { me: info.playerHp, opponent: info.playerHp }, clockOffsetMs: view.clockOffsetMs };
    }
    case 'ROUND_START': {
      const offset = message.serverTime - receivedAt;
      return {
        ...view,
        round: message.round,
        clockOffsetMs: offset,
        startsAt: message.startsAt - offset,
        endsAt: message.endsAt - offset,
        nextRoundAt: null,
        roundOpen: true,
        hp: message.hp,
        score: message.score,
        lastRoundEnd: null,
      };
    }
    case 'HIT':
      if (message.round !== view.round) return view;
      return {
        ...view,
        hp: message.target === 'ME' ? { ...view.hp, me: message.remainingHp } : { ...view.hp, opponent: message.remainingHp },
      };
    case 'SHOT_REJECTED':
      return { ...view, lastRejection: { shotId: message.shotId, reason: message.reason } };
    case 'ROUND_END':
      return { ...view, roundOpen: false, score: message.score, lastRoundEnd: message, opponentLossAt: null };
    case 'MATCH_END':
      return { ...view, roundOpen: false, score: message.score, result: message, opponentLossAt: null };
    case 'MATCH_SAVED':
      return { ...view, saved: message };
    case 'OPPONENT_DISCONNECTED':
      return { ...view, opponentConnected: false, opponentLossAt: message.lossAt === null ? null : message.lossAt - view.clockOffsetMs };
    case 'OPPONENT_RECONNECTED':
      return { ...view, opponentConnected: true, opponentLossAt: null };
    case 'MATCH_STATE': {
      const offset = message.serverTime - receivedAt;
      const finished = message.phase === 'FINISHED';
      return {
        ...view,
        matchId: message.matchId,
        info: {
          bestOf: message.bestOf,
          roundSeconds: message.roundSeconds,
          playerHp: message.playerHp,
          wager: message.wager,
          evenFooting: message.evenFooting,
          me: message.me,
          opponent: message.opponent,
          weapon: message.weapon,
        },
        round: message.round,
        clockOffsetMs: offset,
        startsAt: message.startsAt - offset,
        endsAt: message.endsAt - offset,
        nextRoundAt: message.nextRoundAt === null ? null : message.nextRoundAt - offset,
        roundOpen: !finished && (message.phase === 'COUNTDOWN' || message.phase === 'LIVE'),
        hp: message.hp,
        score: message.score,
        opponentConnected: message.opponentConnected,
        opponentLossAt: message.opponentLossAt === null ? null : message.opponentLossAt - offset,
      };
    }
  }
}
