import type { FlushReport } from '@/store/resultQueue';

import { submitThroughQueue } from '../submitResult';

type R = { id: string };
type A = { id: string; ok: boolean };

function fakeQueue(reports: FlushReport<R, A>[]) {
  const added: R[] = [];
  let i = 0;
  return {
    added,
    add: async (_: string, r: R) => {
      added.push(r);
    },
    flush: async () => reports[Math.min(i++, reports.length - 1)],
  };
}
const empty = (): FlushReport<R, A> => ({ answered: [], dropped: [], remaining: 0, stoppedBy: null });
const same = (a: R, b: R) => a.id === b.id;
const answerFor = (a: A, r: R) => a.id === r.id;

test('서버 답을 찾아 준다', async () => {
  const q = fakeQueue([{ ...empty(), answered: [{ id: 'x', ok: false }, { id: 'me', ok: true }] }]);
  expect(await submitThroughQueue(q, 'u', { id: 'me' }, same, answerFor)).toEqual({ kind: 'answered', answer: { id: 'me', ok: true } });
  expect(q.added).toEqual([{ id: 'me' }]);
});

test('먼저 돌던 전송 때문에 못 찾으면 한 번 더 보낸다', async () => {
  const q = fakeQueue([empty(), { ...empty(), answered: [{ id: 'me', ok: true }] }]);
  expect((await submitThroughQueue(q, 'u', { id: 'me' }, same, answerFor)).kind).toBe('answered');
});

test('거절되면 dropped, 연결이 안 되면 pending', async () => {
  const dropped = fakeQueue([{ ...empty(), dropped: [{ result: { id: 'me' }, code: 'WAVE_TOO_FAST' }] }]);
  expect(await submitThroughQueue(dropped, 'u', { id: 'me' }, same, answerFor)).toEqual({ kind: 'dropped', code: 'WAVE_TOO_FAST' });
  const offline = fakeQueue([{ ...empty(), remaining: 1, stoppedBy: 'network' }]);
  expect(await submitThroughQueue(offline, 'u', { id: 'me' }, same, answerFor)).toEqual({ kind: 'pending', reason: 'network' });
});
