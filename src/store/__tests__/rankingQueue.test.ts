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
});
