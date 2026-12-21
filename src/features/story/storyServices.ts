import AsyncStorage from '@react-native-async-storage/async-storage';

import { authorizedRequest } from '@/features/api';
import { createStoryApi } from '@/net/storyClient';
import { StoryQueue } from '@/store/storyQueue';

/** 서버 주소가 없으면 null */
export const storyApi = authorizedRequest ? createStoryApi(authorizedRequest) : null;

/** 끝난 판 결과를 폰에 쌓았다가 순서대로 보낸다. 서버가 없으면 쌓기만 한다 */
export const storyQueue = new StoryQueue(AsyncStorage, (result) =>
  storyApi ? storyApi.submit(result) : Promise.resolve({ kind: 'unreachable', reason: '서버 주소 없음' }),
);
