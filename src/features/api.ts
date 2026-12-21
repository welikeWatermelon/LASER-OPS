import { sessionManager } from '@/features/session/SessionProvider';
import { API_BASE_URL } from '@/net/apiBaseUrl';
import { type AuthorizedRequest, createAuthorizedRequest } from '@/net/http';

/** 로그인이 필요한 서버 호출. 서버 주소가 없으면 null (서버 없이 도는 모드) */
export const authorizedRequest: AuthorizedRequest | null = API_BASE_URL
  ? createAuthorizedRequest(API_BASE_URL, sessionManager)
  : null;
