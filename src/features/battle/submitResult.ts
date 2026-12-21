import type { FlushReport } from '@/store/resultQueue';

type Queue<T, A> = {
  add(userId: string, result: T): Promise<unknown>;
  flush(userId: string): Promise<FlushReport<T, A>>;
};

export type SubmitOutcome<A> =
  /** 서버가 받았다 */
  | { kind: 'answered'; answer: A }
  /** 서버가 거절해서 큐에서 뺐다 */
  | { kind: 'dropped'; code: string | null }
  /** 아직 못 보냈다 (오프라인 등). 큐에 남아 다음에 다시 보낸다 */
  | { kind: 'pending'; reason: string | null };

/**
 * 끝난 판 결과를 큐에 넣고 바로 보내 본 뒤, 이 결과에 대한 서버 답을 찾는다.
 * 이미 돌던 전송이 이 결과를 넣기 전에 끝났을 수 있어 못 찾으면 한 번 더 보낸다.
 */
export async function submitThroughQueue<T, A>(
  queue: Queue<T, A>,
  userId: string,
  result: T,
  sameResult: (a: T, b: T) => boolean,
  answerFor: (answer: A, result: T) => boolean,
): Promise<SubmitOutcome<A>> {
  await queue.add(userId, result);
  const find = (report: FlushReport<T, A>): SubmitOutcome<A> | null => {
    const answer = report.answered.find((a) => answerFor(a, result));
    if (answer) return { kind: 'answered', answer };
    const dropped = report.dropped.find((d) => sameResult(d.result, result));
    if (dropped) return { kind: 'dropped', code: dropped.code };
    return null;
  };
  let report = await queue.flush(userId);
  let found = find(report);
  if (!found && report.stoppedBy === null) {
    report = await queue.flush(userId);
    found = find(report);
  }
  return found ?? { kind: 'pending', reason: report.stoppedBy };
}
