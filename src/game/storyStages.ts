/**
 * 스토리 스테이지 정의 (계약: docs/contracts/game-config.md "스테이지").
 * 서버 StoryStages와 **같은 규칙**으로 검사한다. 한쪽만 바꾸면 앱은 거절한 설정을 서버는 쓰게 된다.
 * React Native를 쓰지 않는다.
 */
export type StageEnemy = { code: string; count: number };
export type StageWave = { enemies: StageEnemy[] };
export type StageStarRule = { minHpRatio: number; minAccuracy: number };
export type StageDef = {
  code: string;
  chapter: number;
  order: number;
  name: string;
  waves: StageWave[];
  stars: StageStarRule;
  /** 시작 전 작전 브리핑 (스토리 대사, 300자 이하). 없으면 없음 */
  briefing?: string;
};

export const DEFAULT_STARS: StageStarRule = { minHpRatio: 0.5, minAccuracy: 0.7 };
export const MAX_WAVES = 50;
export const MAX_ENEMIES_PER_WAVE = 200;
/** 싱글 플레이어 최대 HP (story.md. 1:1과 같은 100) */
export const PLAYER_MAX_HP = 100;

const CODE = /^[0-9A-Za-z_-]{1,32}$/;
/** 브리핑 최대 길이 (서버 StoryStages.MAX_BRIEFING_LENGTH) */
export const MAX_BRIEFING_LENGTH = 300;

/** 서버 Kotlin isBlank와 같은 공백 (Java isWhitespace ∪ isSpaceChar). JS trim과는 다르다 (FEFF 등) */
const BLANK = /^[\t\n\u000B\f\r\u001C-\u001F\p{Zs}\u2028\u2029]*$/u;

type UnknownRecord = Record<string, unknown>;
const isRecord = (v: unknown): v is UnknownRecord => typeof v === 'object' && v !== null && !Array.isArray(v);
/** 1.0처럼 소수점이 붙은 정수도 정수다 (서버와 같게) */
const positiveInt = (v: unknown): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 2_147_483_647 ? v : null;
const ratio = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null);

function parseStage(raw: unknown, enemyCodes: Set<string>): StageDef | null {
  if (!isRecord(raw)) return null;
  const { code, name, waves } = raw;
  const chapter = positiveInt(raw.chapter);
  const order = positiveInt(raw.order);
  if (typeof code !== 'string' || !CODE.test(code)) return null;
  if (typeof name !== 'string' || BLANK.test(name)) return null;
  if (chapter === null || order === null) return null;
  if (!Array.isArray(waves) || waves.length === 0 || waves.length > MAX_WAVES) return null;

  const parsedWaves: StageWave[] = [];
  for (const wave of waves) {
    if (!isRecord(wave) || !Array.isArray(wave.enemies) || wave.enemies.length === 0) return null;
    const enemies: StageEnemy[] = [];
    for (const e of wave.enemies) {
      if (!isRecord(e) || typeof e.code !== 'string' || !enemyCodes.has(e.code)) return null;
      const count = positiveInt(e.count);
      if (count === null || count > MAX_ENEMIES_PER_WAVE) return null;
      enemies.push({ code: e.code, count });
    }
    parsedWaves.push({ enemies });
  }

  let stars = DEFAULT_STARS;
  if (raw.stars !== undefined && raw.stars !== null) {
    if (!isRecord(raw.stars)) return null;
    const minHpRatio = ratio(raw.stars.minHpRatio);
    const minAccuracy = ratio(raw.stars.minAccuracy);
    if (minHpRatio === null || minAccuracy === null) return null;
    stars = { minHpRatio, minAccuracy };
  }
  // 브리핑: 빼거나 null이면 없음, 문자열이 아니거나 300자 넘으면 규칙 위반 (서버와 같음)
  const briefing = raw.briefing;
  if (briefing !== undefined && briefing !== null && (typeof briefing !== 'string' || briefing.length > MAX_BRIEFING_LENGTH)) return null;
  const stage: StageDef = { code, chapter, order, name, waves: parsedWaves, stars };
  if (typeof briefing === 'string' && !BLANK.test(briefing)) stage.briefing = briefing;
  return stage;
}

/** 검사하고 (chapter, order) 순서로 정렬한다. 하나라도 틀리면 null */
export function parseStages(raw: unknown, enemyCodes: Set<string>): StageDef[] | null {
  if (!Array.isArray(raw)) return null;
  const stages = raw.map((s) => parseStage(s, enemyCodes));
  if (stages.some((s) => s === null)) return null;
  const list = stages as StageDef[];
  if (new Set(list.map((s) => s.code)).size !== list.length) return null;
  if (new Set(list.map((s) => `${s.chapter}-${s.order}`)).size !== list.length) return null;
  return [...list].sort((a, b) => a.chapter - b.chapter || a.order - b.order);
}

export const enemyCount = (stage: StageDef) => stage.waves.reduce((sum, w) => sum + w.enemies.reduce((n, e) => n + e.count, 0), 0);

/** 별: 클리어 1 + 남은 HP 비율 1 + 명중률 1 (서버도 같은 계산. 서버 값이 최종) */
export function starsFor(stage: StageDef, r: { cleared: boolean; hpLeft: number; maxHp: number; shots: number; hits: number }): number {
  if (!r.cleared) return 0;
  let stars = 1;
  if (r.hpLeft / r.maxHp >= stage.stars.minHpRatio) stars += 1;
  if (r.shots > 0 && r.hits / r.shots >= stage.stars.minAccuracy) stars += 1;
  return stars;
}
