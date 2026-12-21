import { simulateRanking } from '../simulateRanking';

const config = {
  version: 1,
  weapons: [{ code: 'BASIC', name: '기본', damage: 100, rpm: 300, magazineSize: 30, reloadMs: 1500 }],
  enemies: [{ code: 'DUMMY', name: '적', hp: 100, radiusM: 0.3 }],
  stages: [],
};

describe('개발용 가짜 랭킹 기록', () => {
  it('서버 검사(웨이브 3초 이상, 시간 합, 처치 ≥ 웨이브, 연사 속도, 처치에 필요한 발사)를 통과할 만하다', () => {
    const r = simulateRanking(config, 5, 10_000_000).result('x')!;
    expect(r.bestWave).toBe(5);
    expect(r.waveDurationsMs).toHaveLength(5);
    expect(Math.min(...r.waveDurationsMs)).toBeGreaterThanOrEqual(3_000);
    expect(r.waveDurationsMs.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(r.playMs);
    expect(r.kills).toBeGreaterThanOrEqual(r.bestWave);
    expect(r.shots).toBeLessThanOrEqual(Math.floor((r.playMs * 300) / 60_000) + 1);
    expect(r.kills).toBeLessThanOrEqual(r.shots);
  });
});
