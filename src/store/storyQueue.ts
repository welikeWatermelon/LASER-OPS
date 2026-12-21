import type { ApiResult } from '../net/http';
import type { StoryResultAnswer, StoryResultInput } from '../net/storyClient';

/** 폰에 남기는 저장소 (AsyncStorage와 같은 모양, 테스트에서 바꿔 끼운다) */
export type QueueStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

/** 큐에 든 결과. 누구의 결과인지 같이 둔다 (계정이 바뀌면 다른 계정으로 내지 않게) */
export type QueuedResult = { userId: string; result: StoryResultInput };

export type FlushReport = {
  /** 서버가 답한 결과 (낸 순서) */
  answered: StoryResultAnswer[];
  /** 서버가 받지 않아 버린 결과 (400, 409 STAGE_LOCKED 등) */
  dropped: { result: StoryResultInput; code: string | null }[];
  /** 아직 못 보내고 남은 수 */
  remaining: number;
  /** 멈춘 이유 (다 보냈으면 null) */
  stoppedBy: string | null;
};

const KEY = 'laserops.storyQueue.v2';
/** 이보다 많이 쌓이면 실패 결과부터, 그다음 오래된 것부터 버린다 (클리어는 뒤 스테이지를 여니 되도록 남긴다) */
export const MAX_QUEUE = 200;

/**
 * 스토리 결과 전송 큐 (계약: story.md "앱이 할 일").
 * - 낸 순서대로, **한 번에 하나씩** 보낸다 (동시에 보내면 앞 스테이지가 처리되기 전이라 뒤가 409가 될 수 있다)
 * - 2xx와 다시 보내도 소용없는 4xx(400·403·404·409 등)는 큐에서 빼고 다음으로
 * - 401·429·5xx·네트워크 오류는 멈추고, 다음에 **같은 resultId**로 다시 보낸다
 * - 지금 계정이 아닌 결과는 보내지 않고 버린다 (토큰이 끝나 새 게스트가 됐거나 다른 계정으로 로그인함)
 * - 저장소 읽고 쓰기는 하나의 줄로 세워 한 번에 하나만 한다 (넣기와 빼기가 겹쳐 결과를 잃지 않게)
 */
export class StoryQueue {
  private flushing: Promise<FlushReport> | null = null;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storage: QueueStorage,
    private readonly send: (result: StoryResultInput) => Promise<ApiResult<StoryResultAnswer>>,
  ) {}

  async pending(): Promise<QueuedResult[]> {
    return this.serial(() => this.read());
  }

  /** 끝난 판을 큐에 넣는다. 같은 resultId는 한 번만 */
  add(userId: string, result: StoryResultInput): Promise<void> {
    return this.serial(async () => {
      const list = await this.read();
      if (list.some((q) => q.result.resultId === result.resultId)) return;
      await this.write(trim([...list, { userId, result }]));
    });
  }

  /** 쌓인 결과를 [userId] 계정으로 보낸다. 이미 보내는 중이면 그 결과를 기다린다 */
  flush(userId: string): Promise<FlushReport> {
    if (!this.flushing) {
      this.flushing = this.run(userId).finally(() => {
        this.flushing = null;
      });
    }
    return this.flushing;
  }

  private async run(userId: string): Promise<FlushReport> {
    const report: FlushReport = { answered: [], dropped: [], remaining: 0, stoppedBy: null };
    for (;;) {
      const head = await this.serial(async () => {
        const list = await this.read();
        // 다른 계정의 결과는 버린다
        const mine = list.filter((q) => q.userId === userId);
        if (mine.length !== list.length) await this.write(mine);
        return mine[0] ?? null;
      });
      if (!head) break;
      const r = await this.send(head.result);
      if (r.kind === 'ok') {
        report.answered.push(r.value);
      } else if (r.kind === 'rejected' && r.status !== 401 && r.status !== 429) {
        report.dropped.push({ result: head.result, code: r.code });
      } else {
        report.stoppedBy = r.kind === 'rejected' ? `HTTP ${r.status}` : r.reason;
        break;
      }
      await this.serial(async () => this.write((await this.read()).filter((q) => q.result.resultId !== head.result.resultId)));
    }
    report.remaining = (await this.pending()).length;
    return report;
  }

  private serial<T>(task: () => Promise<T>): Promise<T> {
    const next = this.chain.then(task, task);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async read(): Promise<QueuedResult[]> {
    try {
      const raw = await this.storage.getItem(KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as QueuedResult[]) : [];
    } catch {
      return [];
    }
  }

  private async write(list: QueuedResult[]) {
    try {
      await this.storage.setItem(KEY, JSON.stringify(list));
    } catch {
      // 저장 실패: 다음 실행 때 다시 보내지 못할 수 있지만 지금 판은 진행한다
    }
  }
}

function trim(list: QueuedResult[]): QueuedResult[] {
  const out = [...list];
  while (out.length > MAX_QUEUE) {
    const failed = out.findIndex((q) => !q.result.cleared);
    out.splice(failed >= 0 ? failed : 0, 1);
  }
  return out;
}
