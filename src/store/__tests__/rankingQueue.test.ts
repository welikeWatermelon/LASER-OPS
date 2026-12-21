import type { RankingRunInput } from '../../net/rankingClient';
import { RankingQueue } from '../rankingQueue';

const memory = () => {
  const map = new Map<string, string>();
  return { getItem: async (k: string) => map.get(k) ?? null, setItem: async (k: string, v: string) => void map.set(k, v) };
};
const run = (id: string): RankingRunInput => ({
  runId: id, configVersion: 1, weaponCode: 'BASIC', bestWave: 3, score: 100, playMs: 90_000, shots: 30, kills: 10, waveDurationsMs: [20_000, 20_000, 20_000],
});

describe('RankingQueue', () => {
  it('runId로 한 번만 넣고, 순서대로 보내고, 멈추면 남긴다', async () => {
    const sent: string[] = [];
    let offline = false;
    const q = new RankingQueue(memory(), async (r) => {
      if (offline) return { kind: 'unreachable', reason: '오프라인' };
      sent.push(r.runId);
      return { kind: 'ok', value: { runId: r.runId, bestWave: r.bestWave, score: r.score } };
    });
    await q.add('u', run('a'));
    await q.add('u', run('a'));
    await q.add('u', run('b'));
    expect((await q.flush('u')).answered.map((a) => a.runId)).toEqual(['a', 'b']);
    offline = true;
    await q.add('u', run('c'));
    expect((await q.flush('u')).remaining).toBe(1);
    expect(sent).toEqual(['a', 'b']);
  });

  it('400은 버리고 다음으로, 다른 계정 기록은 보내지 않는다', async () => {
    const sent: string[] = [];
    const q = new RankingQueue(memory(), async (r) => {
      sent.push(r.runId);
      if (r.runId === 'bad') return { kind: 'rejected', status: 400, code: 'BAD_REQUEST' };
      return { kind: 'ok', value: { runId: r.runId, bestWave: r.bestWave, score: r.score } };
    });
    await q.add('other', run('x'));
    await q.add('u', run('bad'));
    await q.add('u', run('good'));
    const report = await q.flush('u');
    expect(sent).toEqual(['bad', 'good']);
    expect(report.dropped.map((d) => d.result.runId)).toEqual(['bad']);
    expect(report.remaining).toBe(0);
  });

  it('넘치면 깬 웨이브가 가장 낮은 기록(같으면 오래된 것)부터 버린다', async () => {
    const q = new RankingQueue(memory(), async () => ({ kind: 'unreachable', reason: 'x' }));
    await q.add('u', { ...run('best-old'), bestWave: 30 });
    await q.add('u', { ...run('low'), bestWave: 1 });
    for (let i = 0; i < 99; i++) await q.add('u', { ...run(`m${i}`), bestWave: 5 });
    const ids = (await q.pending()).map((x) => x.result.runId);
    expect(ids).toHaveLength(100);
    expect(ids).toContain('best-old');
    expect(ids).not.toContain('low');
  });
});
