import type { ApiResult } from '../net/http';
import type { RankingRunAnswer, RankingRunInput } from '../net/rankingClient';
import { type QueueStorage, ResultQueue } from './resultQueue';

/** 랭킹 기록 전송 큐 (ranking.md: runId로 중복 저장을 막는다). 규칙은 [ResultQueue] */
export class RankingQueue extends ResultQueue<RankingRunInput, RankingRunAnswer> {
  constructor(storage: QueueStorage, send: (run: RankingRunInput) => Promise<ApiResult<RankingRunAnswer>>) {
    super(storage, {
      storageKey: 'laserops.rankingQueue.v1',
      idOf: (r) => r.runId,
      send,
      max: 100,
      // 기록이 낮은 것부터 버린다
      dropFirst: (r) => r.bestWave === 0,
    });
  }
}
