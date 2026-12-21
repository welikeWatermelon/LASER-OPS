import { type ApiResult, type AuthorizedRequest, isRecord, isText } from './http';

/** 계약: docs/contracts/ranking.md (GET /ranking, GET /ranking/me) */
export type RankingPeriod = 'all' | 'weekly';

export type RankingEntry = {
  rank: number;
  nickname: string;
  weaponCode: string;
  bestWave: number;
  isMe: boolean;
};

export type RankingBoard = {
  period: 'ALL' | 'WEEKLY';
  periodStart: string | null;
  periodEnd: string | null;
  entries: RankingEntry[];
};

export type MyRanking = {
  period: 'ALL' | 'WEEKLY';
  totalPlayers: number;
  /** 이 기간에 인정된 기록이 없으면 null */
  rank: number | null;
  bestWave: number | null;
  weaponCode: string | null;
};

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isPeriod = (v: unknown): v is 'ALL' | 'WEEKLY' => v === 'ALL' || v === 'WEEKLY';
const isTextOrNull = (v: unknown): v is string | null => v === null || isText(v);
const isIntOrNull = (v: unknown): v is number | null => v === null || isInt(v);

function parseEntry(raw: unknown): RankingEntry | null {
  if (!isRecord(raw)) return null;
  const { rank, nickname, weaponCode, bestWave, isMe } = raw;
  if (!isInt(rank) || !isText(nickname) || !isText(weaponCode) || !isInt(bestWave) || typeof isMe !== 'boolean') return null;
  return { rank, nickname, weaponCode, bestWave, isMe };
}

export function parseRankingBoard(raw: unknown): RankingBoard | null {
  if (!isRecord(raw) || !isPeriod(raw.period) || !Array.isArray(raw.entries)) return null;
  if (!isTextOrNull(raw.periodStart) || !isTextOrNull(raw.periodEnd)) return null;
  const entries = raw.entries.map(parseEntry);
  if (entries.some((e) => e === null)) return null;
  return { period: raw.period, periodStart: raw.periodStart, periodEnd: raw.periodEnd, entries: entries as RankingEntry[] };
}

export function parseMyRanking(raw: unknown): MyRanking | null {
  if (!isRecord(raw) || !isPeriod(raw.period) || !isInt(raw.totalPlayers)) return null;
  const { rank, bestWave, weaponCode } = raw;
  if (!isIntOrNull(rank) || !isIntOrNull(bestWave) || !isTextOrNull(weaponCode)) return null;
  return { period: raw.period, totalPlayers: raw.totalPlayers, rank, bestWave, weaponCode };
}

/** POST /ranking/runs 본문 (ranking.md) */
export type RankingRunInput = {
  runId: string;
  configVersion: number;
  weaponCode: string;
  bestWave: number;
  score: number;
  playMs: number;
  shots: number;
  kills: number;
  waveDurationsMs: number[];
};

/** 서버는 인정 여부(VALID/SUSPECT)를 알려주지 않는다 (ranking.md) */
export type RankingRunAnswer = { runId: string; bestWave: number; score: number };

export function parseRankingRunAnswer(raw: unknown): RankingRunAnswer | null {
  if (!isRecord(raw)) return null;
  const { runId, bestWave, score } = raw;
  if (!isText(runId) || !isInt(bestWave) || !isInt(score)) return null;
  return { runId, bestWave, score };
}

export type RankingApi = {
  top(period: RankingPeriod): Promise<ApiResult<RankingBoard>>;
  mine(period: RankingPeriod): Promise<ApiResult<MyRanking>>;
  submit(run: RankingRunInput): Promise<ApiResult<RankingRunAnswer>>;
};

export function createRankingApi(request: AuthorizedRequest): RankingApi {
  return {
    top: (period) => request(`/ranking?period=${period}`, { method: 'GET' }, parseRankingBoard),
    mine: (period) => request(`/ranking/me?period=${period}`, { method: 'GET' }, parseMyRanking),
    submit: (run) =>
      request('/ranking/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(run) }, parseRankingRunAnswer),
  };
}
