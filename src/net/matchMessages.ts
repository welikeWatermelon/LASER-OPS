import type { MatchMessage } from './protocol';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isPair = (v: unknown) => isRecord(v) && isNum(v.me) && isNum(v.opponent);
const isSide = (v: unknown) => v === 'ME' || v === 'OPPONENT' || v === 'DRAW';

const REQUIRED: Record<string, (m: Record<string, unknown>) => boolean> = {
  MATCH_START: (m) =>
    isNum(m.bestOf) && isNum(m.roundSeconds) && isNum(m.playerHp) && isStr(m.wager) && isRecord(m.me) && isRecord(m.opponent) && isRecord(m.weapon),
  ROUND_START: (m) => isNum(m.round) && isNum(m.serverTime) && isNum(m.startsAt) && isNum(m.endsAt) && isPair(m.hp) && isPair(m.score),
  HIT: (m) => isNum(m.round) && isStr(m.shotId) && (m.target === 'ME' || m.target === 'OPPONENT') && isNum(m.damage) && isNum(m.remainingHp),
  SHOT_REJECTED: (m) => isStr(m.shotId) && isStr(m.reason),
  ROUND_END: (m) => isNum(m.round) && isSide(m.winner) && isStr(m.reason) && isPair(m.score),
  MATCH_END: (m) => isSide(m.winner) && isStr(m.reason) && isPair(m.score) && isStr(m.wager) && isRecord(m.stats),
  MATCH_SAVED: (m) => isRecord(m.headToHead) && (m.shareUrl === null || isStr(m.shareUrl)),
  OPPONENT_DISCONNECTED: () => true,
  OPPONENT_RECONNECTED: () => true,
  MATCH_STATE: (m) =>
    isStr(m.phase) && isNum(m.round) && isNum(m.serverTime) && isNum(m.startsAt) && isNum(m.endsAt) && isPair(m.hp) && isPair(m.score) &&
    isNum(m.bestOf) && isRecord(m.me) && isRecord(m.opponent) && isRecord(m.weapon),
};

/** `/user/queue/match`(또는 경기 상태 구독 답)로 온 메시지를 읽는다. 모르는 모양이면 null */
export function parseMatchMessage(raw: unknown): MatchMessage | null {
  if (!isRecord(raw) || !isStr(raw.type) || !isStr(raw.matchId)) return null;
  const check = REQUIRED[raw.type];
  if (!check || !check(raw)) return null;
  return raw as unknown as MatchMessage;
}
