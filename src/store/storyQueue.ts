import type { ApiResult } from '../net/http';
import type { StoryResultAnswer, StoryResultInput } from '../net/storyClient';

/** 폰에 남기는 저장소 (AsyncStorage와 같은 모양, 테스트에서 바꿔 끼운다) */
export type QueueStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

export type FlushReport = {
  /** 서버가 답한 결과 (낸 순서) */
  answered: StoryResultAnswer[];
  /** 서버가 받지 않아 버린 결과 (400, 409 STAGE_LOCKED) */
  dropped: { result: StoryResultInput; code: string | null }[];
  /** 아직 못 보내고 남은 수 */
  remaining: number;
  /** 멈춘 이유 (다 보냈으면 null) */
  stoppedBy: string | null;
};

const KEY = 'laserops.storyQueue';
/** 이보다 많이 쌓이면 가장 오래된 것부터 버린다 (폰 저장소를 무한히 쓰지 않게) */
export const MAX_QUEUE = 200;

/**
 * 스토리 결과 전송 큐 (계약: story.md "앱이 할 일").
 * - 낸 순서대로, **한 번에 하나씩** 보낸다 (동시에 보내면 앞 스테이지가 처리되기 전이라 뒤가 409가 될 수 있다)
 * - 2xx·400·409면 큐에서 빼고 다음으로
 * - 429·5xx·네트워크 오류·401이면 멈추고, 다음에 **같은 resultId**로 다시 보낸다
 */
export class StoryQueue {
  private flushing: Promise<FlushReport> | null = null;

  constructor(
    private readonly storage: QueueStorage,
    private readonly send: (result: StoryResultInput) => Promise<ApiResult<StoryResultAnswer>>,
  ) {}

  async pending(): Promise<StoryResultInput[]> {
    try {
      const raw = await this.storage.getItem(KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as StoryResultInput[]) : [];
    } catch {
      return [];
    }
  }

  /** 끝난 판을 큐에 넣는다. 같은 resultId는 한 번만 */
  async add(result: StoryResultInput): Promise<void> {
    const list = await this.pending();
    if (list.some((r) => r.resultId === result.resultId)) return;
    await this.save([...list, result].slice(-MAX_QUEUE));
  }

  /** 쌓인 결과를 보낸다. 이미 보내는 중이면 그 결과를 기다린다 */
  flush(): Promise<FlushReport> {
    if (!this.flushing) {
      this.flushing = this.run().finally(() => {
        this.flushing = null;
      });
    }
    return this.flushing;
  }

  private async run(): Promise<FlushReport> {
    const report: FlushReport = { answered: [], dropped: [], remaining: 0, stoppedBy: null };
    let list = await this.pending();
    while (list.length > 0) {
      const [head] = list;
      const r = await this.send(head);
      if (r.kind === 'ok') {
        report.answered.push(r.value);
      } else if (r.kind === 'rejected' && (r.status === 400 || r.status === 409)) {
        report.dropped.push({ result: head, code: r.code });
      } else {
        report.stoppedBy = r.kind === 'rejected' ? `HTTP ${r.status}` : r.reason;
        break;
      }
      // 보내는 사이에 새 결과가 들어왔을 수 있어 다시 읽고 맨 앞만 뺀다
      list = (await this.pending()).filter((x) => x.resultId !== head.resultId);
      await this.save(list);
    }
    report.remaining = list.length;
    return report;
  }

  private async save(list: StoryResultInput[]) {
    try {
      await this.storage.setItem(KEY, JSON.stringify(list));
    } catch {
      // 저장 실패: 다음 실행 때 다시 보내지 못할 수 있지만 지금 판은 진행한다
    }
  }
}
