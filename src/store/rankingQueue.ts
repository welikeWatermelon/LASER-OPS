import type { ApiResult } from '../net/http';
import type { RankingRunAnswer, RankingRunInput } from '../net/rankingClient';
import { type QueueStorage, ResultQueue } from './resultQueue';

/** 랭킹 기록 전송 큐 (ranking.md: runId로 중복 저장을 막는다). 규칙은 [ResultQueue] */
export class RankingQueue extends ResultQueue<RankingRunInput, RankingRunAnswer> {
  constructor(storage: QueueStorage, send: (run: RankingRunInput) => Promise<ApiResult<RankingRunAnswer>>) {
    super(storage, {
      // v1(무한 웨이브)은 모양이 달라 새 키로 시작한다. 옛 기록은 서버도 지웠다
      storageKey: 'laserops.rankingQueue.v2',
      idOf: (r) => r.runId,
      send,
      max: 100,
      // 점수가 가장 낮은 것부터, 같으면 오래된 것부터 버린다
      pickDrop: (results) => results.reduce((low, r, i) => (r.score < results[low].score ? i : low), 0),
    });
  }
}
