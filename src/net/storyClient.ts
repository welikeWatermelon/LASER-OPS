import { type ApiResult, type AuthorizedRequest, isRecord, isText } from './http';

/** 계약: docs/contracts/story.md */
export type StageStatus = 'LOCKED' | 'OPEN' | 'CLEARED';

export type StoryStageView = {
  code: string;
  order: number;
  name: string;
  waveCount: number;
  enemyCount: number;
  status: StageStatus;
  stars: number;
  bestTimeMs: number | null;
};

export type StoryBoard = {
  configVersion: number;
  cleared: number;
  total: number;
  current: string | null;
  chapters: { chapter: number; stages: StoryStageView[] }[];
};

/** POST /story/results 본문 */
export type StoryResultInput = {
  resultId: string;
  configVersion: number;
  stageCode: string;
  weaponCode: string;
  cleared: boolean;
  playMs: number;
  shots: number;
  hits: number;
  kills: number;
  hpLeft: number;
  maxHp: number;
  waveDurationsMs: number[];
};

export type StoryResultAnswer = {
  resultId: string;
  stageCode: string;
  cleared: boolean;
  accepted: boolean;
  stars: number;
  bestStars: number;
  unlocked: string[];
};

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const STATUSES = ['LOCKED', 'OPEN', 'CLEARED'];

function parseStage(raw: unknown): StoryStageView | null {
  if (!isRecord(raw)) return null;
  const { code, order, name, waveCount, enemyCount, status, stars, bestTimeMs } = raw;
  if (!isText(code) || !isCount(order) || !isText(name) || !isCount(waveCount) || !isCount(enemyCount)) return null;
  if (!STATUSES.includes(status as string) || !isCount(stars) || stars > 3) return null;
  if (bestTimeMs !== null && !isCount(bestTimeMs)) return null;
  return { code, order, name, waveCount, enemyCount, status: status as StageStatus, stars, bestTimeMs };
}

export function parseStoryBoard(raw: unknown): StoryBoard | null {
  if (!isRecord(raw)) return null;
  const { configVersion, cleared, total, current, chapters } = raw;
  if (!isCount(configVersion) || !isCount(cleared) || !isCount(total) || !Array.isArray(chapters)) return null;
  if (current !== null && !isText(current)) return null;
  const parsed: StoryBoard['chapters'] = [];
  for (const c of chapters) {
    if (!isRecord(c) || !isCount(c.chapter) || !Array.isArray(c.stages)) return null;
    const stages = c.stages.map(parseStage);
    if (stages.some((s) => s === null)) return null;
    parsed.push({ chapter: c.chapter, stages: stages as StoryStageView[] });
  }
  return { configVersion, cleared, total, current, chapters: parsed };
}

export function parseStoryAnswer(raw: unknown): StoryResultAnswer | null {
  if (!isRecord(raw)) return null;
  const { resultId, stageCode, cleared, accepted, stars, bestStars, unlocked } = raw;
  if (!isText(resultId) || !isText(stageCode) || typeof cleared !== 'boolean' || typeof accepted !== 'boolean') return null;
  if (!isCount(stars) || stars > 3 || !isCount(bestStars) || bestStars > 3 || !Array.isArray(unlocked) || !unlocked.every(isText)) return null;
  return { resultId, stageCode, cleared, accepted, stars, bestStars, unlocked: unlocked as string[] };
}

export type StoryApi = {
  board(): Promise<ApiResult<StoryBoard>>;
  submit(result: StoryResultInput): Promise<ApiResult<StoryResultAnswer>>;
};

export function createStoryApi(request: AuthorizedRequest): StoryApi {
  return {
    board: () => request('/story/stages', { method: 'GET' }, parseStoryBoard),
    submit: (result) =>
      request(
        '/story/results',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(result) },
        parseStoryAnswer,
      ),
  };
}
