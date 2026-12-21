import type { EnemyRole } from '@/game/enemyBehavior';
import type { Vec3 } from '@/game/types';

/**
 * 적 3D 모델을 어떻게 움직일지 (dev/orders/002 GFX-03). 순수 TS라서 three·React를 쓰지 않는다.
 * - 코드로 움직이는 것: 드론 프로펠러·흔들림, 센트리 포탑 회전, 전차 궤도·장갑판
 * - 모델에 든 클립: 로봇견 Run/Attack/Hit/Death, 메크 Idle/Walk/Attack/Hit/Death (한 번에 하나)
 */

export const ENEMY_MODEL_FILE: Record<EnemyRole, 'drone' | 'sentry' | 'dog' | 'tank' | 'mech'> = {
  DRONE: 'drone',
  RANGED: 'sentry',
  CHARGER: 'dog',
  TANK: 'tank',
  BOSS: 'mech',
};

/** 맞으면 Hit 클립을 이만큼 튼다 */
export const HIT_REACT_MS = 300;

export type EnemyPose = {
  /** 다가오는 중 (멈출 거리보다 멀다) */
  moving: boolean;
  /** 공격 직전 경고 중이거나 방금 공격함 */
  attacking: boolean;
  /** 마지막으로 맞은 시각 */
  hitAt: number | null;
  /** 쓰러진 시각 (잔해) */
  diedAt: number | null;
  now: number;
};

export type ClipChoice = { clip: string; loop: boolean; timeScale: number };

/** 클립이 든 모델(로봇견·메크)에서 지금 틀 클립. 클립이 없는 모델은 null */
export function clipFor(role: EnemyRole, pose: EnemyPose): ClipChoice | null {
  if (role !== 'CHARGER' && role !== 'BOSS') return null;
  if (pose.diedAt !== null) return { clip: 'Death', loop: false, timeScale: 1 };
  if (pose.hitAt !== null && pose.now - pose.hitAt < HIT_REACT_MS) return { clip: 'Hit', loop: false, timeScale: 1 };
  if (pose.attacking) return { clip: 'Attack', loop: true, timeScale: 1 };
  if (role === 'CHARGER') return { clip: 'Run', loop: true, timeScale: pose.moving ? 1 : 0.35 };
  return pose.moving ? { clip: 'Walk', loop: true, timeScale: 1 } : { clip: 'Idle', loop: true, timeScale: 1 };
}

/** 전차 장갑판: HP가 25% 줄 때마다 하나씩 떨어진다. 남은 장갑판 수 (4 → 0) */
export function armorPlatesLeft(hp: number, maxHp: number): number {
  if (maxHp <= 0) return 0;
  const lost = 1 - Math.max(0, Math.min(maxHp, hp)) / maxHp;
  // 부동소수점 때문에 정확히 25%를 잃었는데 0.2499…가 되지 않게
  const dropped = Math.min(4, Math.floor(lost * 4 + 1e-9));
  return 4 - dropped;
}

/** 드론 프로펠러 각도 (라디안). 초당 25바퀴 정도면 화면에서 흐릿하게 보인다 */
export const propellerAngle = (now: number, index: number) => ((now / 1000) * 25 * 2 * Math.PI + index * 0.7) % (2 * Math.PI);

/** 드론이 제자리에서 위아래로 흔들리는 높이 (m). 적마다 박자가 다르게 */
export const droneBob = (now: number, seed: number) => Math.sin(now / 420 + seed) * 0.04;

/** 센트리 포탑 각도 (라디안, 0 = 플레이어 쪽). 평소엔 좌우로 훑고, 경고·사격 때는 플레이어를 정확히 본다 */
export function sentryTurretYaw(now: number, attacking: boolean, seed: number): number {
  if (attacking) return 0;
  return Math.sin(now / 900 + seed) * 0.45;
}

/** 전차 궤도 무늬가 흘러간 양 (텍스처 한 장 = 1). 움직일 때만 */
export const trackScroll = (now: number, moving: boolean) => (moving ? ((now / 1000) * 0.8) % 1 : 0);

/**
 * 모델이 플레이어(원점)를 보게 하는 수평 회전 (세계 z축 기준, 라디안).
 * 모델은 glTF 규칙대로 위가 +Y, 앞이 -Z이고, +90° X축 회전으로 세계(위 +z)에 세운 뒤 이 각도만큼 돌린다
 * (세운 뒤 모델 앞은 세계 +y).
 */
export function yawToFace(position: Vec3): number {
  return Math.atan2(position[0], -position[1]);
}

/** 문자열 id → 0~2π 박자 차이 (같은 종류 적이 똑같이 움직이지 않게) */
export function seedOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) | 0;
  return ((h >>> 0) % 6283) / 1000;
}
