import type { ApiResult } from '../../net/http';
import type { StoryResultAnswer, StoryResultInput } from '../../net/storyClient';
import { StoryQueue } from '../storyQueue';

const memory = () => {
  const map = new Map<string, string>();
  return { getItem: async (k: string) => map.get(k) ?? null, setItem: async (k: string, v: string) => void map.set(k, v) };
};
const result = (id: string, stageCode = '1-1'): StoryResultInput => ({
  resultId: id, configVersion: 2, stageCode, weaponCode: 'BASIC', cleared: true, playMs: 20_000,
  shots: 4, hits: 3, kills: 3, hpLeft: 80, maxHp: 100, waveDurationsMs: [15_000],
});
const answer = (r: StoryResultInput): ApiResult<StoryResultAnswer> => ({
  kind: 'ok',
  value: { resultId: r.resultId, stageCode: r.stageCode, cleared: true, accepted: true, stars: 3, bestStars: 3, unlocked: [] },
});

describe('StoryQueue', () => {
  it('한 번에 하나씩 낸 순서대로 보낸다', async () => {
    let inFlight = 0;
    const order: string[] = [];
    const q = new StoryQueue(memory(), async (r) => {
      inFlight += 1;
      expect(inFlight).toBe(1);
      order.push(r.resultId);
      await new Promise((res) => setTimeout(res, 1));
      inFlight -= 1;
      return answer(r);
    });
    await q.add(result('a'));
    await q.add(result('b', '1-2'));
    await q.add(result('a'));
    const [r1, r2] = await Promise.all([q.flush(), q.flush()]);
    expect(r1).toBe(r2);
    expect(order).toEqual(['a', 'b']);
    expect(r1.remaining).toBe(0);
    expect(await q.pending()).toEqual([]);
  });

  it('400·409는 버리고 다음으로, 429·네트워크 오류는 멈추고 남긴다', async () => {
    const answers: ApiResult<StoryResultAnswer>[] = [
      { kind: 'rejected', status: 409, code: 'STAGE_LOCKED' },
      { kind: 'rejected', status: 429, code: 'TOO_MANY_REQUESTS' },
    ];
    const q = new StoryQueue(memory(), async () => answers.shift()!);
    await q.add(result('a'));
    await q.add(result('b'));
    await q.add(result('c'));
    const report = await q.flush();
    expect(report.dropped.map((d) => d.code)).toEqual(['STAGE_LOCKED']);
    expect(report.stoppedBy).toBe('HTTP 429');
    expect((await q.pending()).map((r) => r.resultId)).toEqual(['b', 'c']);

    const q2 = new StoryQueue(memory(), async () => ({ kind: 'unreachable', reason: '오프라인' }));
    await q2.add(result('z'));
    expect((await q2.flush()).stoppedBy).toBe('오프라인');
    expect(await q2.pending()).toHaveLength(1);
  });
});
