import type { ApiResult } from '../../net/http';
import type { StoryResultAnswer, StoryResultInput } from '../../net/storyClient';
import { MAX_QUEUE, StoryQueue } from '../storyQueue';

/** AsyncStorage처럼 읽고 쓰기가 비동기로 늦게 끝나는 저장소 */
const slowMemory = () => {
  const map = new Map<string, string>();
  const tick = () => new Promise((r) => setTimeout(r, Math.random() * 3));
  return {
    getItem: async (k: string) => {
      await tick();
      return map.get(k) ?? null;
    },
    setItem: async (k: string, v: string) => {
      await tick();
      map.set(k, v);
    },
  };
};
const result = (id: string, stageCode = '1-1', cleared = true): StoryResultInput => ({
  resultId: id, configVersion: 2, stageCode, weaponCode: 'BASIC', cleared, playMs: 20_000,
  shots: 4, hits: 3, kills: 3, hpLeft: 80, maxHp: 100, waveDurationsMs: [15_000],
});
const answer = (r: StoryResultInput): ApiResult<StoryResultAnswer> => ({
  kind: 'ok',
  value: { resultId: r.resultId, stageCode: r.stageCode, cleared: true, accepted: true, stars: 3, bestStars: 3, unlocked: [] },
});
const ids = async (q: StoryQueue) => (await q.pending()).map((x) => x.result.resultId);

describe('StoryQueue', () => {
  it('한 번에 하나씩 낸 순서대로 보낸다, 같은 resultId는 한 번만', async () => {
    let inFlight = 0;
    const order: string[] = [];
    const q = new StoryQueue(slowMemory(), async (r) => {
      inFlight += 1;
      expect(inFlight).toBe(1);
      order.push(r.resultId);
      await new Promise((res) => setTimeout(res, 1));
      inFlight -= 1;
      return answer(r);
    });
    await q.add('u', result('a'));
    await q.add('u', result('b', '1-2'));
    await q.add('u', result('a'));
    const [r1, r2] = await Promise.all([q.flush('u'), q.flush('u')]);
    expect(r1).toBe(r2);
    expect(order).toEqual(['a', 'b']);
    expect(r1.remaining).toBe(0);
  });

  it('보내는 중에 넣거나, 동시에 둘을 넣어도 잃지 않는다', async () => {
    const sent: string[] = [];
    const q = new StoryQueue(slowMemory(), async (r) => {
      sent.push(r.resultId);
      await new Promise((res) => setTimeout(res, 5));
      return answer(r);
    });
    await q.add('u', result('a'));
    const flushing = q.flush('u');
    await Promise.all([q.add('u', result('c')), q.add('u', result('d')), q.add('u', result('e'))]);
    await flushing;
    await q.flush('u');
    expect(sent.sort()).toEqual(['a', 'c', 'd', 'e']);
    expect(await ids(q)).toEqual([]);
  });

  it('다시 보내도 소용없는 4xx는 버리고 다음으로, 401·429·네트워크 오류는 멈추고 남긴다', async () => {
    const answers: ApiResult<StoryResultAnswer>[] = [
      { kind: 'rejected', status: 409, code: 'STAGE_LOCKED' },
      { kind: 'rejected', status: 404, code: null },
      { kind: 'rejected', status: 429, code: 'TOO_MANY_REQUESTS' },
    ];
    const q = new StoryQueue(slowMemory(), async () => answers.shift()!);
    for (const id of ['a', 'b', 'c', 'd']) await q.add('u', result(id));
    const report = await q.flush('u');
    expect(report.dropped.map((d) => d.code)).toEqual(['STAGE_LOCKED', null]);
    expect(report.stoppedBy).toBe('HTTP 429');
    expect(await ids(q)).toEqual(['c', 'd']);

    for (const stop of [{ kind: 'unreachable', reason: '오프라인' }, { kind: 'rejected', status: 401, code: null }] as const) {
      const q2 = new StoryQueue(slowMemory(), async () => stop);
      await q2.add('u', result('z'));
      expect((await q2.flush('u')).stoppedBy).not.toBeNull();
      expect(await ids(q2)).toEqual(['z']);
    }
  });

  it('다른 계정의 결과는 보내지 않고 버린다', async () => {
    const sent: string[] = [];
    const q = new StoryQueue(slowMemory(), async (r) => {
      sent.push(r.resultId);
      return answer(r);
    });
    await q.add('old-guest', result('a'));
    await q.add('me', result('b'));
    await q.flush('me');
    expect(sent).toEqual(['b']);
    expect(await ids(q)).toEqual([]);
  });

  it('너무 많이 쌓이면 실패 결과부터 버린다', async () => {
    const q = new StoryQueue(slowMemory(), async (r) => answer(r));
    await q.add('u', result('fail', '1-1', false));
    for (let i = 0; i < MAX_QUEUE; i++) await q.add('u', result(`c${i}`));
    const list = await ids(q);
    expect(list).toHaveLength(MAX_QUEUE);
    expect(list).not.toContain('fail');
    expect(list[0]).toBe('c0');
  });
});
