import type { ApiResult } from '../net/http';
import type { StoryResultAnswer, StoryResultInput } from '../net/storyClient';
import { type FlushReport as Report, type QueueStorage, type Queued, ResultQueue } from './resultQueue';

export type { QueueStorage } from './resultQueue';
export type QueuedResult = Queued<StoryResultInput>;
export type FlushReport = Report<StoryResultInput, StoryResultAnswer>;

/** 이보다 많이 쌓이면 실패 결과부터, 그다음 오래된 것부터 버린다 (클리어는 뒤 스테이지를 여니 되도록 남긴다) */
export const MAX_QUEUE = 200;

/** 스토리 결과 전송 큐 (계약: story.md "앱이 할 일"). 규칙은 [ResultQueue] */
export class StoryQueue extends ResultQueue<StoryResultInput, StoryResultAnswer> {
  constructor(storage: QueueStorage, send: (result: StoryResultInput) => Promise<ApiResult<StoryResultAnswer>>) {
    super(storage, {
      storageKey: 'laserops.storyQueue.v2',
      idOf: (r) => r.resultId,
      send,
      max: MAX_QUEUE,
      pickDrop: (results) => results.findIndex((r) => !r.cleared),
    });
  }
}
