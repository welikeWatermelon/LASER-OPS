import type { EnemyStats } from './types';

/** 적 종류 (game-config.md enemies[].role, SGL-01) */
export type EnemyRole = 'DRONE' | 'RANGED' | 'CHARGER' | 'TANK' | 'BOSS';
export const ENEMY_ROLES: readonly EnemyRole[] = ['DRONE', 'RANGED', 'CHARGER', 'TANK', 'BOSS'];

export type EnemyBehavior = {
  role: EnemyRole;
  speedMps: number;
  stopDistanceM: number;
  attackEveryMs: number;
  attackDamage: number;
  attackWarnMs: number;
};

/**
 * 설정에 행동 값이 없을 때 (v1·v2 설정, 앱 내장 기본값). 서버 EnemyStat 기본값과 같아야 한다.
 * 서버 API는 기본값을 채워 내려주지만, 폰에 캐시된 옛 설정에는 없을 수 있다
 */
export const DEFAULT_ENEMY_BEHAVIOR: EnemyBehavior = {
  role: 'DRONE',
  speedMps: 0.22,
  stopDistanceM: 2,
  attackEveryMs: 3_000,
  attackDamage: 10,
  attackWarnMs: 700,
};

export function behaviorOf(stats: EnemyStats): EnemyBehavior {
  const d = DEFAULT_ENEMY_BEHAVIOR;
  return {
    role: stats.role ?? d.role,
    speedMps: stats.speedMps ?? d.speedMps,
    stopDistanceM: stats.stopDistanceM ?? d.stopDistanceM,
    attackEveryMs: stats.attackEveryMs ?? d.attackEveryMs,
    attackDamage: stats.attackDamage ?? d.attackDamage,
    attackWarnMs: stats.attackWarnMs ?? d.attackWarnMs,
  };
}
