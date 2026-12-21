import type { GameConfig } from '@/game/gameConfig';
import type { StageDef } from '@/game/storyStages';
import { StoryRun, WAVE_INTRO_MS } from '@/game/storyRun';

/**
 * 개발 모드 전용. AR 전투 화면이 없는 빌드에서 결과 제출·진행도 흐름을 확인하려고,
 * 실제 플레이처럼 한 판을 흉내 내 끝낸다: 웨이브마다 안내 시간 뒤에 적이 나오고, 무기 연사 속도를 지키고,
 * 적마다 한 발은 빗나가고, 첫 웨이브에서 조금 맞는다.
 * 적이 아주 많은 스테이지는 2시간을 넘어 결과가 안 나올 수 있다 (개발용이라 그대로 둔다).
 */
export function simulateClear(stage: StageDef, config: GameConfig, now: number): StoryRun {
  const weapon = config.weapons[0];
  const hpByCode = new Map(config.enemies.map((e) => [e.code, e.hp]));
  const shotGap = Math.ceil(60_000 / weapon.rpm) + 150;
  /** 적이 나타나 조준할 때까지 */
  const aimMs = 1_500;
  const hitsFor = (code: string) => Math.ceil((hpByCode.get(code) ?? 1) / weapon.damage);

  // 먼저 걸리는 시간을 세고, 그만큼 전에 시작한 것으로 한다
  let total = 0;
  for (const wave of stage.waves) {
    total += WAVE_INTRO_MS;
    for (const e of wave.enemies) total += e.count * (aimMs + (hitsFor(e.code) + 1) * shotGap);
  }
  let t = now - total;
  const run = new StoryRun(stage, config.version, weapon.code, t);
  let shot = 0;
  stage.waves.forEach((wave, w) => {
    t = run.waveReadyAt();
    for (const e of wave.enemies) {
      const needed = hitsFor(e.code);
      for (let i = 0; i < e.count; i++) {
        // 적 하나에 한 발씩은 빗나간다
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
    if (w === 0) run.damaged(20, t);
  });
  return run;
}
