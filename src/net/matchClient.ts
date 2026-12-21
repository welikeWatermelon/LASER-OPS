import type { ApiResult, AuthorizedRequest } from './http';
import type { MatchEndReason, Side } from './protocol';

/** GET /matches/{matchId} (realtime.md 결과 다시 보기) */
export type MatchSideResult = { nickname: string; weaponCode: string; roundsWon: number; shots: number; hits: number };
export type MatchResultView = {
  matchId: string;
  winner: Side;
  reason: MatchEndReason;
  bestOf: number;
  wager: string;
  endedAt: string;
  me: MatchSideResult;
  opponent: MatchSideResult;
  headToHead: { wins: number; losses: number; draws: number };
  shareUrl: string | null;
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isStr = (v: unknown): v is string => typeof v === 'string';
const SIDES = ['ME', 'OPPONENT', 'DRAW'];
const REASONS = ['KO', 'TIME', 'FORFEIT', 'DISCONNECT'];

function parseSide(raw: unknown): MatchSideResult | null {
  if (!isRecord(raw)) return null;
  const { nickname, weaponCode, roundsWon, shots, hits } = raw;
  if (!isStr(nickname) || !isStr(weaponCode) || !isInt(roundsWon) || !isInt(shots) || !isInt(hits)) return null;
  return { nickname, weaponCode, roundsWon, shots, hits };
}

export function parseMatchResult(raw: unknown): MatchResultView | null {
  if (!isRecord(raw)) return null;
  const { matchId, winner, reason, bestOf, wager, endedAt, headToHead, shareUrl } = raw;
  const me = parseSide(raw.me);
  const opponent = parseSide(raw.opponent);
  if (!isStr(matchId) || !SIDES.includes(winner as string) || !REASONS.includes(reason as string)) return null;
  if (!isInt(bestOf) || !isStr(wager) || !isStr(endedAt) || !me || !opponent || !isRecord(headToHead)) return null;
  const { wins, losses, draws } = headToHead;
  if (!isInt(wins) || !isInt(losses) || !isInt(draws)) return null;
  if (shareUrl !== null && shareUrl !== undefined && !isStr(shareUrl)) return null;
  return {
    matchId,
    winner: winner as Side,
    reason: reason as MatchEndReason,
    bestOf,
    wager,
    endedAt,
    me,
    opponent,
    headToHead: { wins, losses, draws },
    shareUrl: shareUrl ?? null,
  };
}

export type MatchApi = { result(matchId: string): Promise<ApiResult<MatchResultView>> };

export function createMatchApi(request: AuthorizedRequest): MatchApi {
  return { result: (matchId) => request(`/matches/${encodeURIComponent(matchId)}`, { method: 'GET' }, parseMatchResult) };
}

/** 명중률 (쏜 게 없으면 null) */
export const accuracy = (shots: number, hits: number) => (shots > 0 ? Math.round((hits / shots) * 100) : null);
