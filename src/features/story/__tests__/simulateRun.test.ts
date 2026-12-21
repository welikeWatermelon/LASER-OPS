import { parseStages } from '@/game/storyStages';

import { simulateClear } from '../simulateRun';

describe('개발용 가짜 클리어', () => {
  it('서버 검사(웨이브 3초 이상, 연사 속도, 맞힘 수)를 통과할 만한 기록을 만든다. 적 1마리 웨이브도', () => {
    const stages = parseStages(
      [
        { code: '1-1', chapter: 1, order: 1, name: 'a', waves: [{ enemies: [{ code: 'DUMMY', count: 1 }] }, { enemies: [{ code: 'DUMMY', count: 3 }] }] },
      ],
      new Set(['DUMMY']),
    )!;
    const config = {
      version: 2,
      weapons: [{ code: 'BASIC', name: '기본', damage: 100, rpm: 300, magazineSize: 30, reloadMs: 1500 }],
      enemies: [{ code: 'DUMMY', name: '적', hp: 100, radiusM: 0.3 }],
      stages,
    };
    const result = simulateClear(stages[0], config, 1_000_000).result('s')!;
    expect(result.cleared).toBe(true);
    expect(Math.min(...result.waveDurationsMs)).toBeGreaterThanOrEqual(3_000);
    expect(result.waveDurationsMs.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(result.playMs);
    expect(result.shots).toBeLessThanOrEqual((result.playMs * 300) / 60_000 + 1);
    expect(result.hits).toBeGreaterThanOrEqual(result.kills);
    expect(result.hits).toBeLessThanOrEqual(result.shots);
  });
});
