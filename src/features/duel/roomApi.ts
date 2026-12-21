import { authorizedRequest } from '@/features/api';
import { createRoomApi } from '@/net/roomClient';

/** 서버 주소가 없으면 null */
export const roomApi = authorizedRequest ? createRoomApi(authorizedRequest) : null;
