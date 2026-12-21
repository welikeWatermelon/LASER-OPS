import AsyncStorage from '@react-native-async-storage/async-storage';

import { authorizedRequest } from '@/features/api';
import { createRankingApi } from '@/net/rankingClient';
import { RankingQueue } from '@/store/rankingQueue';

/** 서버 주소가 없으면 null */
export const rankingApi = authorizedRequest ? createRankingApi(authorizedRequest) : null;

/** 끝난 판 기록을 폰에 쌓았다가 순서대로 보낸다 (오프라인이면 쌓기만) */
export const rankingQueue = new RankingQueue(AsyncStorage, (run) =>
  rankingApi ? rankingApi.submit(run) : Promise.resolve({ kind: 'unreachable', reason: '서버 주소 없음' }),
);
