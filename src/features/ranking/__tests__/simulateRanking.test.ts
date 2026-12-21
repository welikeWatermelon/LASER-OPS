import { timeAttackScore } from '@/game/timeAttack';

import { simulateRanking } from '../simulateRanking';

const config = {
  version: 1,
  weapons: [{ code: 'BASIC', name: '기본', damage: 100, rpm: 300, magazineSize: 30, reloadMs: 1500 }],
  enemies: [{ code: 'DUMMY', name: '적', hp: 100, radiusM: 0.3 }],
  stages: [],
};

describe('개발용 가짜 랭킹 기록', () => {
  it('서버 검사(점수 재계산, 연사 속도, 명중 ≤ 발사, 처치 속도)를 통과할 만하다', () => {
    const r = simulateRanking(config, 10_000_000).result('x')!;
    expect(r.kills.length).toBeGreaterThan(20);
    expect(r.score).toBe(timeAttackScore(r.kills, config.enemies));
    expect(r.shots).toBeLessThanOrEqual(301);
    expect(r.hits).toBeLessThanOrEqual(r.shots);
    expect(r.hits).toBeGreaterThanOrEqual(r.kills.length);
    r.kills.forEach((k, i) => {
      expect(k.atMs).toBeLessThanOrEqual(60_000);
      // i+1마리를 잡으려면 i+1발이 필요하다
      expect(i + 1).toBeLessThanOrEqual(Math.floor((k.atMs * 300) / 60_000) + 1);
    });
  });
});
