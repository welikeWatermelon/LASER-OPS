import { type ApiResult, type AuthorizedRequest, isRecord, isText } from './http';

/** 계약: docs/contracts/ranking.md (GET /ranking, GET /ranking/me) */
export type RankingPeriod = 'all' | 'weekly';

export type RankingEntry = {
  rank: number;
  nickname: string;
  weaponCode: string;
  score: number;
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
  score: number | null;
  weaponCode: string | null;
};

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isPeriod = (v: unknown): v is 'ALL' | 'WEEKLY' => v === 'ALL' || v === 'WEEKLY';
const isTextOrNull = (v: unknown): v is string | null => v === null || isText(v);
const isIntOrNull = (v: unknown): v is number | null => v === null || isInt(v);

function parseEntry(raw: unknown): RankingEntry | null {
  if (!isRecord(raw)) return null;
  const { rank, nickname, weaponCode, score, isMe } = raw;
  if (!isInt(rank) || !isText(nickname) || !isText(weaponCode) || !isInt(score) || typeof isMe !== 'boolean') return null;
  return { rank, nickname, weaponCode, score, isMe };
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
  const { rank, score, weaponCode } = raw;
  if (!isIntOrNull(rank) || !isIntOrNull(score) || !isTextOrNull(weaponCode)) return null;
  return { period: raw.period, totalPlayers: raw.totalPlayers, rank, score, weaponCode };
}

/** 처치 한 번: 카운트다운이 끝난 뒤 몇 ms에 어떤 적을 쓰러뜨렸나 (0 ~ 60,000) */
export type RankingKill = { atMs: number; enemyCode: string };

/** POST /ranking/runs 본문 (ranking.md, 60초 타임어택) */
export type RankingRunInput = {
  runId: string;
  configVersion: number;
  weaponCode: string;
  score: number;
  shots: number;
  hits: number;
  /** 시각 순서 */
  kills: RankingKill[];
};

/** 서버는 인정 여부(VALID/SUSPECT)를 알려주지 않는다 (ranking.md) */
export type RankingRunAnswer = { runId: string; score: number; kills: number };

export function parseRankingRunAnswer(raw: unknown): RankingRunAnswer | null {
  if (!isRecord(raw)) return null;
  const { runId, score, kills } = raw;
  if (!isText(runId) || !isInt(score) || !isInt(kills)) return null;
  return { runId, score, kills };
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
