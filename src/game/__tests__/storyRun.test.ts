import { parseStages } from '../storyStages';
import { StoryRun } from '../storyRun';

const [stage] = parseStages(
  [{ code: '1-2', chapter: 1, order: 2, name: 'b', waves: [{ enemies: [{ code: 'DUMMY', count: 2 }] }, { enemies: [{ code: 'DUMMY', count: 1 }] }] }],
  new Set(['DUMMY']),
)!;

describe('StoryRun', () => {
  it('웨이브를 다 깨면 클리어, 서버에 낼 결과가 계약 모양', () => {
    const run = new StoryRun(stage, 2, 'BASIC', 1_000);
    expect(run.waveEnemies()).toEqual([{ code: 'DUMMY', count: 2 }]);
    run.fired();
    run.hit(true, 5_000);
    run.fired();
    run.fired();
    run.hit(true, 9_000); // 1웨이브 끝 (8초)
    expect(run.current.wave).toBe(1);
    expect(run.current.remainingInWave).toBe(1);
    run.damaged(30, 10_000);
    run.fired();
    run.hit(true, 20_000); // 2웨이브 끝 (11초)
    expect(run.current.status).toBe('CLEARED');
    expect(run.localStars()).toBe(3);
    expect(run.result('r1')).toEqual({
      resultId: 'r1',
      configVersion: 2,
      stageCode: '1-2',
      weaponCode: 'BASIC',
      cleared: true,
      playMs: 19_000,
      shots: 4,
      hits: 3,
      kills: 3,
      hpLeft: 70,
      maxHp: 100,
      waveDurationsMs: [8_000, 11_000],
    });
  });

  it('HP가 0이면 실패, 깬 웨이브만 낸다. 끝난 뒤 사건은 무시', () => {
    const run = new StoryRun(stage, 2, 'BASIC', 0);
    expect(run.result('x')).toBeNull();
    run.fired();
    run.hit(true, 4_000);
    run.fired();
    run.hit(true, 6_000);
    run.damaged(150, 7_000);
    expect(run.current.status).toBe('FAILED');
    run.fired();
    expect(run.current.shots).toBe(2);
    expect(run.result('x')).toMatchObject({ cleared: false, hpLeft: 0, kills: 2, waveDurationsMs: [6_000], playMs: 7_000 });
    expect(run.localStars()).toBe(0);
  });

  it('그만두면 실패로 끝난다', () => {
    const run = new StoryRun(stage, 2, 'BASIC', 0);
    run.quit(3_000);
    expect(run.result('q')).toMatchObject({ cleared: false, waveDurationsMs: [], playMs: 3_000, hpLeft: 100 });
  });
});

describe('개발용 가짜 클리어', () => {
  it('서버 검사(웨이브 3초 이상, 연사 속도, 맞힘 수)를 통과할 만한 기록을 만든다', () => {
    const { simulateClear } = require('../../features/story/simulateRun');
    const config = {
      version: 2,
      weapons: [{ code: 'BASIC', name: '기본', damage: 100, rpm: 300, magazineSize: 30, reloadMs: 1500 }],
      enemies: [{ code: 'DUMMY', name: '적', hp: 100, radiusM: 0.3 }],
      stages: [stage],
    };
    const result = simulateClear(stage, config, 1_000_000).result('s');
    expect(result.cleared).toBe(true);
    expect(Math.min(...result.waveDurationsMs)).toBeGreaterThanOrEqual(3_000);
    expect(result.waveDurationsMs.reduce((a: number, b: number) => a + b, 0)).toBeLessThanOrEqual(result.playMs);
    expect(result.shots).toBeLessThanOrEqual((result.playMs * 300) / 60_000 + 1);
    expect(result.hits).toBeGreaterThanOrEqual(result.kills);
  });
});
