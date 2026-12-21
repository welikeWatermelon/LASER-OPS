import type { EnemyRole } from '@/game/enemyBehavior';

/**
 * 파괴 연출 입자 (dev/orders/002 GFX-03: 스파크, 파편, 연기). 순수 TS.
 * 같은 seed면 같은 모양이라 테스트할 수 있다. 위치는 적 중심 기준 (세계 좌표, 위 +z, m)
 */

export type ParticleKind = 'spark' | 'debris' | 'smoke';

export type Particle = {
  kind: ParticleKind;
  velocity: [number, number, number];
  lifeMs: number;
  /** 시작 크기 (m) */
  size: number;
  spin: number;
};

export type ParticleFrame = { position: [number, number, number]; opacity: number; scale: number; rotation: number };

const GRAVITY = 9.8;

/** 0~1 난수 (mulberry32) */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 위쪽 반구로 흩어지는 방향 */
function spray(r: () => number, speed: number, upBias: number): [number, number, number] {
  const a = r() * Math.PI * 2;
  const up = upBias + r() * (1 - upBias);
  const side = Math.sqrt(Math.max(0, 1 - up * up));
  return [Math.cos(a) * side * speed, Math.sin(a) * side * speed, up * speed];
}

/** 적 종류별 크기 배율. 보스·전차는 크게 터진다 */
const SCALE: Record<EnemyRole, number> = { DRONE: 0.8, RANGED: 1, CHARGER: 1, TANK: 1.4, BOSS: 2 };

/** 처치: 스파크 + 파편 + 연기 */
export function killBurst(role: EnemyRole, seed: number): Particle[] {
  const r = rng(seed);
  const k = SCALE[role];
  const out: Particle[] = [];
  for (let i = 0; i < Math.round(22 * k); i += 1)
    out.push({ kind: 'spark', velocity: spray(r, (2 + r() * 2.5) * Math.sqrt(k), 0.1), lifeMs: 350 + r() * 250, size: 0.025, spin: 0 });
  for (let i = 0; i < Math.round(7 * k); i += 1)
    out.push({ kind: 'debris', velocity: spray(r, 1.2 + r() * 1.8, 0.3), lifeMs: 900 + r() * 400, size: (0.04 + r() * 0.05) * k, spin: (r() - 0.5) * 18 });
  for (let i = 0; i < Math.round(5 * k); i += 1)
    out.push({
      kind: 'smoke',
      velocity: [(r() - 0.5) * 0.3, (r() - 0.5) * 0.3, 0.35 + r() * 0.3],
      lifeMs: 1200 + r() * 500,
      size: (0.12 + r() * 0.1) * k,
      spin: (r() - 0.5) * 2,
    });
  return out;
}

/** 명중(안 죽음): 작은 스파크만 */
export function hitBurst(seed: number): Particle[] {
  const r = rng(seed);
  return Array.from({ length: 8 }, () => ({ kind: 'spark' as const, velocity: spray(r, 1.5 + r() * 1.5, 0), lifeMs: 180 + r() * 120, size: 0.018, spin: 0 }));
}

/** 가장 오래 남는 입자가 사라지는 시간 */
export const burstLifeMs = (ps: readonly Particle[]) => ps.reduce((m, p) => Math.max(m, p.lifeMs), 0);

/** 터진 뒤 [elapsedMs]일 때 입자 하나의 모습. 다 탔으면 null */
export function particleAt(p: Particle, elapsedMs: number): ParticleFrame | null {
  if (elapsedMs < 0 || elapsedMs >= p.lifeMs) return null;
  const t = elapsedMs / 1000;
  const life = elapsedMs / p.lifeMs;
  const [vx, vy, vz] = p.velocity;
  if (p.kind === 'smoke') {
    // 연기는 떠오르며 커지고 옅어진다 (중력 없음, 점점 느려짐)
    const drift = 1 - Math.exp(-t * 1.5);
    return { position: [(vx * drift) / 1.5, (vy * drift) / 1.5, (vz * drift) / 1.5], opacity: 0.55 * (1 - life), scale: p.size * (1 + life * 2.5), rotation: p.spin * t };
  }
  const g = p.kind === 'debris' ? GRAVITY : GRAVITY * 0.5;
  return {
    position: [vx * t, vy * t, vz * t - 0.5 * g * t * t],
    opacity: p.kind === 'spark' ? 1 - life * life : life < 0.75 ? 1 : (1 - life) / 0.25,
    scale: p.kind === 'spark' ? p.size * (1 - life * 0.6) : p.size,
    rotation: p.spin * t,
  };
}
