import type { Aim } from './aim';
import { aimAtTargets } from './aim';
import type { GameCore } from './gameCore';
import type { LocalHitAuthority } from './hitAuthority';
import { behaviorOf, type EnemyBehavior } from './enemyBehavior';
import { directionOf } from './lookSpace';
import type { StageEnemy } from './storyStages';
import type { EnemyStats, Target, Vec3 } from './types';

/** 스토리·랭킹 한 판 기록이 공통으로 가진 것 */
export type BattleRun = {
  current: { status: string; wave: number };
  waveReadyAt(): number;
  fired(shotId: string): void;
  hit(shotId: string, killed: boolean, now: number, enemyCode?: string): void;
  /** 피해를 받음. false를 돌려주면 적용 안 됨(예: 경직 면역) → 피격 연출도 안 한다 */
  damaged(amount: number, now: number): void | boolean;
  /** 시간 흐름 (타임어택: 카운트다운·제한 시간) */
  tick?(now: number): void;
  /** 쏠 수 있나 (타임어택: 경직 중이면 못 쏨). 없으면 진행 중일 때 항상 */
  canFire?(now: number): boolean;
};

/** 적을 내보내는 방식 */
export type SpawnPlan =
  /** 스토리: 웨이브마다 정해진 적을 한꺼번에 */
  | { kind: 'waves'; waveSpec: () => readonly StageEnemy[] }
  /** 랭킹 타임어택: 화면에 늘 [alive]마리가 있게, 잡으면 [respawnMs] 뒤 하나씩 */
  | { kind: 'continuous'; alive: number; respawnMs: number; pickCode: () => string };

/**
 * 적이 나타나는 자리 (스펙 SGL-01: 적은 플레이어 주변 2~5m). 적마다 다른 행동 값(속도·멈추는 거리·공격)은
 * 게임 설정 enemies에서 읽는다 (enemyBehavior.ts)
 */
export const ENEMY_SPAWN = {
  distanceM: [4.2, 5],
  /** 처음 바라본 방향 기준 좌우로 이 각도 안에 나온다 */
  spreadDeg: 60,
  pitchDeg: [-6, 10],
} as const;

/**
 * 화면 연출(손맛 피드백)을 위한 사건. 판정·기록과는 상관없다
 * - hit: 적을 맞힘. 처치면 killed. position은 맞은 순간 적 위치 (처치되면 적이 목록에서 빠지므로)
 * - attack: 적이 나를 공격함 (피해가 있는 공격만)
 * - aimed: 공격 경고가 시작됨 (저격형 조준 등 연출용)
 */
export type BattleEvent =
  | { kind: 'hit'; enemyId: string; enemyCode: string; role: EnemyBehavior['role']; damage: number; remainingHp: number; killed: boolean; position: Vec3; at: number }
  | { kind: 'attack'; enemyId: string; role: EnemyBehavior['role']; damage: number; position: Vec3; at: number }
  | { kind: 'aimed'; enemyId: string; role: EnemyBehavior['role']; position: Vec3; at: number };

export type BattleEnemy = {
  id: string;
  code: string;
  name: string;
  behavior: EnemyBehavior;
  heading: number;
  pitch: number;
  distance: number;
  radius: number;
  maxHp: number;
  nextAttackAt: number | null;
  /** 경고 사건을 보낸 공격 시각 (같은 공격에 두 번 보내지 않게) */
  warnedFor: number | null;
};

/**
 * 카메라 전투 진행: 웨이브마다 적을 내보내고, 다가오게 하고, 가까이 오면 공격하게 한다.
 * 명중은 게임 코어(LocalHitAuthority)가 확정하고, 여기서는 처치를 한 판 기록(StoryRun·RankingRun)에 넘긴다.
 * 시간·난수·id는 밖에서 넣는다 (테스트를 위해). React Native를 쓰지 않는다.
 */
export class BattleDirector {
  private enemies: BattleEnemy[] = [];
  private spawnedWave: number | null = null;
  private lastTickAt: number | null = null;
  private nextSpawnAt = 0;
  /** 지금 처리 중인 발사의 시각. 명중·처치 시각은 이 값을 쓴다 (판정 중에 시계를 다시 읽으면 처치 간격이 발사 간격보다 짧아질 수 있다) */
  private firingAt: number | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners = new Set<(event: BattleEvent) => void>();

  constructor(
    private readonly core: GameCore,
    authority: LocalHitAuthority,
    private readonly run: BattleRun,
    private readonly options: {
      enemyStats: readonly EnemyStats[];
      spawn: SpawnPlan;
      /** 시작할 때 바라본 수평 각도 (라디안) */
      originHeading: number;
      random?: () => number;
      newId: () => string;
      now: () => number;
    },
  ) {
    authority.onHit((hit) => {
      const killed = hit.remainingHp <= 0;
      const enemy = this.enemies.find((e) => e.id === hit.targetId);
      const at = this.firingAt ?? this.options.now();
      this.run.hit(hit.shotId, killed, at, enemy?.code);
      if (enemy) {
        this.dispatch({
          kind: 'hit',
          enemyId: enemy.id,
          enemyCode: enemy.code,
          role: enemy.behavior.role,
          damage: hit.damage,
          remainingHp: hit.remainingHp,
          killed,
          position: this.positionOf(enemy),
          at,
        });
      }
      if (killed && this.options.spawn.kind === 'continuous') {
        this.nextSpawnAt = Math.max(this.nextSpawnAt, at + this.options.spawn.respawnMs);
      }
      if (killed) this.enemies = this.enemies.filter((e) => e.id !== hit.targetId);
      this.emit();
    });
  }

  /** 화면 연출용 사건 듣기 (BattleEvent) */
  onEvent(listener: (event: BattleEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  get visibleEnemies(): readonly BattleEnemy[] {
    return this.enemies;
  }

  /** 적의 지금 위치 (m, 세계 좌표. 플레이어가 원점) */
  positionOf(enemy: BattleEnemy): Vec3 {
    const d = directionOf(enemy.heading, enemy.pitch);
    return [d[0] * enemy.distance, d[1] * enemy.distance, d[2] * enemy.distance];
  }

  /** 지금 HP (게임 코어가 가진 값) */
  hpOf(enemy: BattleEnemy): number {
    return this.core.getState().targets.find((t) => t.id === enemy.id)?.hp ?? 0;
  }

  /** 지금 조준 방향으로 쏘면 어떻게 잴지 (조준점이 적 위에 있는지 표시에도 쓴다) */
  aim(forward: Vec3): Aim | null {
    const targets: Target[] = this.enemies.map((e) => ({
      id: e.id,
      kind: e.code,
      position: this.positionOf(e),
      radius: e.radius,
      hp: this.hpOf(e),
    }));
    return aimAtTargets({ position: [0, 0, 0], forward }, targets);
  }

  /** 발사. 쐈으면 true (연사 속도·탄창·장전은 게임 코어가 막는다) */
  fire(forward: Vec3): boolean {
    const now = this.options.now();
    if (this.run.current.status !== 'PLAYING') return false;
    if (this.run.canFire && !this.run.canFire(now)) return false;
    this.firingAt = now;
    let fired: boolean;
    try {
      fired = this.core.fire(this.aim(forward), now);
    } finally {
      this.firingAt = null;
    }
    const shotId = this.core.getState().lastShot?.shotId;
    if (fired && shotId) this.run.fired(shotId);
    this.emit();
    return fired;
  }

  /** 시간이 흐른다: 웨이브 내보내기, 다가오기, 공격 */
  tick(now: number): void {
    this.run.tick?.(now);
    if (this.run.current.status !== 'PLAYING') return;
    const dt = this.lastTickAt === null ? 0 : Math.max(0, Math.min(500, now - this.lastTickAt));
    this.lastTickAt = now;
    this.core.settleReload(now);

    const plan = this.options.spawn;
    if (plan.kind === 'waves') {
      const wave = this.run.current.wave;
      if (this.spawnedWave !== wave && now >= this.run.waveReadyAt()) {
        this.spawnedWave = wave;
        this.spawnAll(plan.waveSpec().flatMap((s) => Array.from({ length: s.count }, () => s.code)));
      }
    } else if (now >= this.run.waveReadyAt() && now >= this.nextSpawnAt && this.enemies.length < plan.alive) {
      // 처음에는 한꺼번에, 그다음은 하나씩
      const missing = this.spawnedWave === null ? plan.alive : 1;
      this.spawnedWave = 1;
      this.spawnAll(Array.from({ length: missing }, () => plan.pickCode()));
      this.nextSpawnAt = now + plan.respawnMs;
    }

    for (const enemy of this.enemies) {
      const { stopDistanceM, speedMps, attackEveryMs, attackDamage, attackWarnMs } = enemy.behavior;
      // 공격 경고가 시작되는 순간 한 번 (연출용)
      if (enemy.nextAttackAt !== null && enemy.warnedFor !== enemy.nextAttackAt && now >= enemy.nextAttackAt - attackWarnMs && attackDamage > 0) {
        enemy.warnedFor = enemy.nextAttackAt;
        this.dispatch({ kind: 'aimed', enemyId: enemy.id, role: enemy.behavior.role, position: this.positionOf(enemy), at: now });
      }
      if (enemy.distance > stopDistanceM) {
        enemy.distance = Math.max(stopDistanceM, enemy.distance - (speedMps * dt) / 1000);
        if (enemy.distance === stopDistanceM) enemy.nextAttackAt = now + attackEveryMs;
      } else if (enemy.nextAttackAt === null) {
        // 나온 자리가 이미 멈추는 거리 안이면(멈추는 거리 4.2m 이상) 그 자리에서 공격을 시작한다
        enemy.nextAttackAt = now + attackEveryMs;
      } else if (now >= enemy.nextAttackAt) {
        enemy.nextAttackAt = now + attackEveryMs;
        // 피해 0인 적은 위협만 한다 (랭킹 경직도 없음)
        if (attackDamage > 0 && this.run.damaged(attackDamage, now) !== false) {
          this.dispatch({ kind: 'attack', enemyId: enemy.id, role: enemy.behavior.role, damage: attackDamage, position: this.positionOf(enemy), at: now });
        }
        if (this.run.current.status !== 'PLAYING') break;
      }
    }
    this.emit();
  }

  private spawnAll(codes: string[]) {
    const random = this.options.random ?? Math.random;
    const { distanceM: spawnDistanceM, spreadDeg, pitchDeg } = ENEMY_SPAWN;
    const continuous = this.options.spawn.kind === 'continuous';
    const n = codes.length;
    codes.forEach((code, i) => {
      const stats = this.options.enemyStats.find((e) => e.code === code);
      // 설정 검증을 거친 스테이지라 생기면 안 된다. 다른 적으로 바꾸면 HP가 달라 서버 검증과 어긋나서 바로 알린다
      if (!stats) throw new Error(`게임 설정에 없는 적 코드: ${code}`);
      // 좌우로 고르게 펼치고 조금씩 흔든다
      // 타임어택에서 하나씩 나올 때는 좌우 범위 안 아무 데나 (흔들림 없이)
      const single = continuous && n === 1;
      const slot = single ? random() : n === 1 ? 0.5 : i / (n - 1);
      const jitter = single ? 0 : (random() - 0.5) * (spreadDeg / Math.max(1, n));
      const headingDeg = -spreadDeg + slot * 2 * spreadDeg + jitter;
      const enemy: BattleEnemy = {
        id: this.options.newId(),
        code: stats.code,
        name: stats.name,
        behavior: behaviorOf(stats),
        heading: this.options.originHeading + (headingDeg * Math.PI) / 180,
        pitch: ((pitchDeg[0] + random() * (pitchDeg[1] - pitchDeg[0])) * Math.PI) / 180,
        distance: spawnDistanceM[0] + random() * (spawnDistanceM[1] - spawnDistanceM[0]),
        radius: stats.radiusM,
        maxHp: stats.hp,
        nextAttackAt: null,
        warnedFor: null,
      };
      this.core.addTarget({ id: enemy.id, kind: enemy.code, position: this.positionOf(enemy), radius: enemy.radius, hp: stats.hp });
      this.enemies.push(enemy);
    });
  }

  private dispatch(event: BattleEvent) {
    this.eventListeners.forEach((l) => l(event));
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }
}
