import type { GameConfig } from '@/game/gameConfig';
import { COUNTDOWN_MS, TIME_LIMIT_MS, TimeAttackRun } from '@/game/timeAttack';

/**
 * 개발 모드 전용. 카메라 없이 기록 제출·랭킹 흐름을 확인하려고 60초 타임어택 한 판을 흉내 낸다.
 * 무기 연사 속도를 지키고, 적마다 한 발씩 빗나가며, 조준에 [aimMs]씩 걸린다 (짧으면 콤보가 이어진다).
 */
export function simulateRanking(config: GameConfig, now: number, aimMs = 1_200): TimeAttackRun {
  const weapon = config.weapons[0];
  const enemy = config.enemies[0];
  const shotGap = Math.ceil(60_000 / weapon.rpm) + 50;
  const needed = Math.ceil(enemy.hp / weapon.damage);
  const createdAt = now - COUNTDOWN_MS - TIME_LIMIT_MS - 100;
  const run = new TimeAttackRun(config.version, weapon.code, config.enemies, createdAt);
  let t = run.playStartsAt;
  run.tick(t);
  let shot = 0;
  for (;;) {
    t += aimMs + shotGap;
    if (t + needed * shotGap > run.endsAt) break;
    run.fired(`sim-${shot++}`);
    for (let h = 0; h < needed; h++) {
      t += shotGap;
      const id = `sim-${shot++}`;
      run.fired(id);
      run.hit(id, h === needed - 1, t, enemy.code);
    }
  }
  run.tick(run.endsAt);
  return run;
}
