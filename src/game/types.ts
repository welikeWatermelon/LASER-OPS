import type { EnemyRole } from './enemyBehavior';

export type Vec3 = readonly [x: number, y: number, z: number];

export type CameraPose = {
  position: Vec3;
  /** 카메라가 보는 방향 */
  forward: Vec3;
};

export type Target = {
  id: string;
  kind: string;
  /** 대상 중심 (월드 좌표, m) */
  position: Vec3;
  /** 판정 반지름 (m) */
  radius: number;
  hp: number;
};

export type WeaponStats = {
  code: string;
  name: string;
  damage: number;
  /** 분당 발사 수 */
  rpm: number;
  magazineSize: number;
  /** 재장전 시간(ms) */
  reloadMs: number;
};

export type EnemyStats = {
  code: string;
  name: string;
  hp: number;
  /** 명중 판정 반지름(m) */
  radiusM: number;
  /** 랭킹 타임어택 처치 점수 (game-config.md: 없으면 100) */
  points?: number;
  /** 랭킹 타임어택에 나오는 비율 (없으면 1, 0이면 안 나옴) */
  rankingWeight?: number;
  /** 적 행동 (game-config.md). 없으면 enemyBehavior.ts의 기본값 */
  role?: EnemyRole;
  speedMps?: number;
  stopDistanceM?: number;
  attackEveryMs?: number;
  attackDamage?: number;
  attackWarnMs?: number;
};
