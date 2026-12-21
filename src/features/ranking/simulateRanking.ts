import type { GameConfig } from '@/game/gameConfig';
import { RankingRun, rankingWaveSize } from '@/game/rankingRun';
import { WAVE_INTRO_MS } from '@/game/storyRun';

/**
 * 개발 모드 전용. AR 전투 화면이 없는 빌드에서 기록 제출·랭킹 흐름을 확인하려고, [waves]개 웨이브를 깨고
 * 다음 웨이브에서 쓰러지는 한 판을 흉내 낸다 (웨이브 안내 시간, 연사 속도, 적마다 한 발 빗나감).
 */
export function simulateRanking(config: GameConfig, waves: number, now: number): RankingRun {
  const weapon = config.weapons[0];
  const enemy = config.enemies[0];
  const shotGap = Math.ceil(60_000 / weapon.rpm) + 150;
  const aimMs = 1_500;
  const needed = Math.ceil(enemy.hp / weapon.damage);
  const perEnemy = aimMs + (needed + 1) * shotGap;

  let total = 0;
  for (let w = 1; w <= waves; w++) total += WAVE_INTRO_MS + rankingWaveSize(w) * perEnemy;
  total += WAVE_INTRO_MS + 1_000;
  let t = now - total;
  const run = new RankingRun(config.version, weapon.code, t);
  let shot = 0;
  for (let w = 1; w <= waves; w++) {
    t = run.waveReadyAt();
    for (let i = 0; i < rankingWaveSize(w); i++) {
      t += aimMs + shotGap;
      run.fired(`sim-${shot++}`);
      for (let h = 0; h < needed; h++) {
        t += shotGap;
        const id = `sim-${shot++}`;
        run.fired(id);
        run.hit(id, h === needed - 1, t);
      }
    }
  }
  run.damaged(1_000, run.waveReadyAt() + 1_000);
  return run;
}
