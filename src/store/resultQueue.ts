import type { ApiResult } from '../net/http';

/** 폰에 남기는 저장소 (AsyncStorage와 같은 모양, 테스트에서 바꿔 끼운다) */
export type QueueStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

/** 큐에 든 결과. 누구의 결과인지 같이 둔다 (계정이 바뀌면 다른 계정으로 내지 않게) */
export type Queued<T> = { userId: string; result: T };

export type FlushReport<T, A> = {
  /** 서버가 답한 결과 (낸 순서) */
  answered: A[];
  /** 서버가 받지 않아 버린 결과 (400, 409 등) */
  dropped: { result: T; code: string | null }[];
  /** 아직 못 보내고 남은 수 */
  remaining: number;
  /** 멈춘 이유 (다 보냈으면 null) */
  stoppedBy: string | null;
};

export type ResultQueueOptions<T, A> = {
  storageKey: string;
  /** 같은 결과를 두 번 넣지 않게, 서버도 이 값으로 중복을 막는다 (resultId, runId) */
  idOf: (result: T) => string;
  send: (result: T) => Promise<ApiResult<A>>;
  /** 이보다 많이 쌓이면 버린다 */
  max: number;
  /** 넘칠 때 버릴 결과의 위치 (없거나 -1이면 가장 오래된 것) */
  pickDrop?: (results: T[]) => number;
};

/**
 * 오프라인에서 쌓았다가 순서대로 보내는 결과 큐 (스토리·랭킹 공통. story.md "앱이 할 일", ranking.md).
 * - 낸 순서대로, **한 번에 하나씩** 보낸다
 * - 2xx와 다시 보내도 소용없는 4xx(400·403·404·409 등)는 큐에서 빼고 다음으로
 * - 401·429·5xx·네트워크 오류는 멈추고, 다음에 **같은 id**로 다시 보낸다 (서버가 중복을 막는다)
 * - 지금 계정이 아닌 결과는 보내지 않고 버린다
 * - 저장소 읽고 쓰기는 하나의 줄로 세워 한 번에 하나만 한다 (넣기와 빼기가 겹쳐 결과를 잃지 않게)
 */
export class ResultQueue<T, A> {
  private flushing: Promise<FlushReport<T, A>> | null = null;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storage: QueueStorage,
    private readonly options: ResultQueueOptions<T, A>,
  ) {}

  pending(): Promise<Queued<T>[]> {
    return this.serial(() => this.read());
  }

  /** 끝난 판을 큐에 넣는다. 같은 id는 한 번만 */
  add(userId: string, result: T): Promise<void> {
    const { idOf } = this.options;
    return this.serial(async () => {
      const list = await this.read();
      if (list.some((q) => idOf(q.result) === idOf(result))) return;
      await this.write(this.trim([...list, { userId, result }]));
    });
  }

  /** 쌓인 결과를 [userId] 계정으로 보낸다. 이미 보내는 중이면 그 결과를 기다린다 */
  flush(userId: string): Promise<FlushReport<T, A>> {
    if (!this.flushing) {
      this.flushing = this.run(userId).finally(() => {
        this.flushing = null;
      });
    }
    return this.flushing;
  }

  private async run(userId: string): Promise<FlushReport<T, A>> {
    const { idOf, send } = this.options;
    const report: FlushReport<T, A> = { answered: [], dropped: [], remaining: 0, stoppedBy: null };
    for (;;) {
      const head = await this.serial(async () => {
        const list = await this.read();
        const mine = list.filter((q) => q.userId === userId);
        if (mine.length !== list.length) await this.write(mine);
        return mine[0] ?? null;
      });
      if (!head) break;
      const r = await send(head.result);
      if (r.kind === 'ok') {
        report.answered.push(r.value);
      } else if (r.kind === 'rejected' && r.status !== 401 && r.status !== 429) {
        report.dropped.push({ result: head.result, code: r.code });
      } else {
        report.stoppedBy = r.kind === 'rejected' ? `HTTP ${r.status}` : r.reason;
        break;
      }
      const id = idOf(head.result);
      await this.serial(async () => this.write((await this.read()).filter((q) => idOf(q.result) !== id)));
    }
    report.remaining = (await this.pending()).length;
    return report;
  }

  private trim(list: Queued<T>[]): Queued<T>[] {
    const { max, pickDrop } = this.options;
    const out = [...list];
    while (out.length > max) {
      const picked = pickDrop ? pickDrop(out.map((q) => q.result)) : -1;
      out.splice(picked >= 0 && picked < out.length ? picked : 0, 1);
    }
    return out;
  }

  private serial<R>(task: () => Promise<R>): Promise<R> {
    const next = this.chain.then(task, task);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async read(): Promise<Queued<T>[]> {
    try {
      const raw = await this.storage.getItem(this.options.storageKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as Queued<T>[]) : [];
    } catch {
      return [];
    }
  }

  private async write(list: Queued<T>[]) {
    try {
      await this.storage.setItem(this.options.storageKey, JSON.stringify(list));
    } catch {
      // 저장 실패: 다음 실행 때 다시 보내지 못할 수 있지만 지금 판은 진행한다
    }
  }
}
