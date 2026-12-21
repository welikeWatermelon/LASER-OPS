import { type ApiResult, type HttpOptions, isRecord, isText, requestJson } from './http';

/** 계약: docs/contracts/auth.md */
export type UserInfo = {
  id: string;
  nickname: string;
  isGuest: boolean;
  createdAt: string;
};

export type AuthTokens = {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
};

export type AuthResponse = { user: UserInfo; tokens: AuthTokens };

export type { ApiResult } from './http';

export type AuthApi = {
  startGuest(): Promise<ApiResult<AuthResponse>>;
  refresh(refreshToken: string): Promise<ApiResult<AuthResponse>>;
  me(accessToken: string): Promise<ApiResult<UserInfo>>;
};

export function parseUser(raw: unknown): UserInfo | null {
  if (!isRecord(raw)) return null;
  const { id, nickname, isGuest, createdAt } = raw;
  if (!isText(id) || !isText(nickname) || typeof isGuest !== 'boolean' || !isText(createdAt)) return null;
  return { id, nickname, isGuest, createdAt };
}

function parseAuthResponse(raw: unknown): AuthResponse | null {
  if (!isRecord(raw) || !isRecord(raw.tokens)) return null;
  const user = parseUser(raw.user);
  const { accessToken, accessTokenExpiresAt, refreshToken, refreshTokenExpiresAt } = raw.tokens;
  if (!user || ![accessToken, accessTokenExpiresAt, refreshToken, refreshTokenExpiresAt].every(isText)) return null;
  return {
    user,
    tokens: {
      accessToken: accessToken as string,
      accessTokenExpiresAt: accessTokenExpiresAt as string,
      refreshToken: refreshToken as string,
      refreshTokenExpiresAt: refreshTokenExpiresAt as string,
    },
  };
}

export function createAuthApi(baseUrl: string, options: HttpOptions = {}): AuthApi {
  const call = <T>(path: string, init: RequestInit, parse: (raw: unknown) => T | null) =>
    requestJson(baseUrl, path, init, parse, options);

  return {
    startGuest: () => call('/auth/guest', { method: 'POST' }, parseAuthResponse),
    refresh: (refreshToken) =>
      call(
        '/auth/refresh',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) },
        parseAuthResponse,
      ),
    me: (accessToken) => call('/me', { headers: { Authorization: `Bearer ${accessToken}` } }, parseUser),
  };
}
