import { parseStages, type StageDef } from './storyStages';
import type { EnemyStats, WeaponStats } from './types';

/**
 * 서버가 내려주는 게임 설정. 모양은 docs/contracts/game-config.md
 * 앱에 들어 있는 기본값은 version 0이다.
 */
export type GameConfig = {
  version: number;
  weapons: WeaponStats[];
  enemies: EnemyStats[];
  /** 스토리 스테이지 정의, (chapter, order) 순서 (game-config.md "스테이지") */
  stages: StageDef[];
};

type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

const isPositiveInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

const isPositiveNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/** 결과 제출(랭킹·스토리)과 FIRE가 이 모양만 받는다 (game-config.md 값 규칙) */
const WEAPON_CODE = /^[A-Z0-9_]{1,32}$/;
const MAX_POINTS = 100_000;

function parseWeapon(raw: unknown): WeaponStats | null {
  if (!isRecord(raw)) return null;
  const { code, name, damage, rpm, magazineSize, reloadMs } = raw;
  if (!isText(code) || !WEAPON_CODE.test(code) || !isText(name)) return null;
  if (![damage, rpm, magazineSize, reloadMs].every(isPositiveInt)) return null;
  return {
    code,
    name,
    damage: damage as number,
    rpm: rpm as number,
    magazineSize: magazineSize as number,
    reloadMs: reloadMs as number,
  };
}

function parseEnemy(raw: unknown): EnemyStats | null {
  if (!isRecord(raw)) return null;
  const { code, name, hp, radiusM, points, rankingWeight } = raw;
  // 적 code도 무기와 같은 모양 (랭킹 처치 목록이 이 모양만 받는다)
  if (!isText(code) || !WEAPON_CODE.test(code) || !isText(name) || !isPositiveInt(hp) || !isPositiveNumber(radiusM)) return null;
  const enemy: EnemyStats = { code, name, hp, radiusM };
  if (points !== undefined) {
    if (!isPositiveInt(points) || points > MAX_POINTS) return null;
    enemy.points = points;
  }
  if (rankingWeight !== undefined) {
    if (typeof rankingWeight !== 'number' || !Number.isInteger(rankingWeight) || rankingWeight < 0 || rankingWeight > 100) return null;
    enemy.rankingWeight = rankingWeight;
  }
  return enemy;
}

function parseList<T>(raw: unknown, parseItem: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const items = raw.map(parseItem);
  return items.every((item): item is T => item !== null) ? items : null;
}

const hasUniqueCodes = (items: { code: string }[]) => new Set(items.map((item) => item.code)).size === items.length;

/** 서버가 내려주는 설정의 최소 버전. 0은 앱 내장 기본값만 쓴다 */
export const MIN_SERVER_CONFIG_VERSION = 1;

/**
 * 서버 응답이나 저장본을 검사한다. 하나라도 이상하면 통째로 null.
 * 규칙은 docs/contracts/game-config.md "값 규칙"이고 서버(GameConfigValidator)도 같은 규칙을 쓴다.
 * 이상한 설정을 일부만 쓰면 게임이 어긋나므로, 차라리 저장본·기본값을 쓴다.
 * 무기·적이 하나도 없으면 게임을 할 수 없으므로 이것도 null.
 * 선택 화면이 생기기 전까지 weapons[0]이 기본 무기, enemies[0]이 기본 적이다.
 */
export function parseGameConfig(raw: unknown, minVersion = 0): GameConfig | null {
  if (!isRecord(raw)) return null;
  const { version } = raw;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < minVersion) return null;
  const weapons = parseList(raw.weapons, parseWeapon);
  const enemies = parseList(raw.enemies, parseEnemy);
  if (!weapons || !enemies) return null;
  if (!hasUniqueCodes(weapons) || !hasUniqueCodes(enemies)) return null;
  // 랭킹에 나올 적이 하나는 있어야 한다 (서버와 같은 규칙)
  if (!enemies.some((e) => (e.rankingWeight ?? 1) > 0)) return null;
  const stages = parseStages(raw.stages, new Set(enemies.map((e) => e.code)));
  if (!stages) return null;
  return { version, weapons, enemies, stages };
}
