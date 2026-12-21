import type { GameConfig } from '@/game/gameConfig';
import type { StageDef } from '@/game/storyStages';
import { StoryRun } from '@/game/storyRun';

/**
 * 개발 모드 전용. AR 전투 화면이 없는 빌드에서 결과 제출·진행도 흐름을 확인하려고,
 * 무기 연사 속도에 맞는 시간 간격으로 한 판을 흉내 내 끝낸다 (가끔 빗나가고, 조금 맞는다).
 */
export function simulateClear(stage: StageDef, config: GameConfig, now: number): StoryRun {
  const weapon = config.weapons[0];
  const hpByCode = new Map(config.enemies.map((e) => [e.code, e.hp]));
  const shotGap = Math.ceil(60_000 / weapon.rpm) + 150;
  const waveBreak = 4_000;
  /** 적이 나타나 조준할 때까지 (실제 플레이처럼 웨이브가 몇 초는 걸리게) */
  const aimMs = 1_500;

  // 먼저 걸리는 시간을 세고, 그만큼 전에 시작한 것으로 한다
  let total = 0;
  for (const wave of stage.waves) {
    for (const e of wave.enemies) total += e.count * (aimMs + (Math.ceil((hpByCode.get(e.code) ?? 1) / weapon.damage) + 1) * shotGap);
    total += waveBreak;
  }
  let t = now - total;
  const run = new StoryRun(stage, config.version, weapon.code, t);
  stage.waves.forEach((wave, w) => {
    for (const e of wave.enemies) {
      const needed = Math.ceil((hpByCode.get(e.code) ?? 1) / weapon.damage);
      for (let i = 0; i < e.count; i++) {
        // 적 하나에 한 발씩은 빗나간다
        t += aimMs + shotGap;
        run.fired();
        for (let h = 0; h < needed; h++) {
          t += shotGap;
          run.fired();
          run.hit(h === needed - 1, t);
        }
      }
    }
    if (w === 0) run.damaged(20, t);
    t += waveBreak;
  });
  return run;
}
