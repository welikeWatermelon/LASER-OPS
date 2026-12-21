import { joinUrl } from './apiBaseUrl';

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

/**
 * 서버 호출 결과. 던지지 않고 세 갈래로 돌려준다.
 * - ok: 성공
 * - rejected: 서버가 분명히 거절함 (401 등). 토큰을 버려야 하는 경우
 * - unreachable: 서버에 못 닿음 (오프라인, 타임아웃, 5xx, 이상한 응답). 토큰은 그대로 둔다
 */
export type ApiResult<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'rejected'; status: number; code: string | null }
  | { kind: 'unreachable'; reason: string };

export type AuthApi = {
  startGuest(): Promise<ApiResult<AuthResponse>>;
  refresh(refreshToken: string): Promise<ApiResult<AuthResponse>>;
  me(accessToken: string): Promise<ApiResult<UserInfo>>;
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

function parseUser(raw: unknown): UserInfo | null {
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

const DEFAULT_TIMEOUT_MS = 5000;

export function createAuthApi(
  baseUrl: string,
  { fetchFn = fetch, timeoutMs = DEFAULT_TIMEOUT_MS }: { fetchFn?: typeof fetch; timeoutMs?: number } = {},
): AuthApi {
  async function call<T>(path: string, init: RequestInit, parse: (raw: unknown) => T | null): Promise<ApiResult<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(joinUrl(baseUrl, path), {
        ...init,
        headers: { Accept: 'application/json', ...(init.headers as Record<string, string> | undefined) },
        signal: controller.signal,
      });
      // 4xx는 서버가 분명히 거절한 것. 5xx는 서버 문제라 토큰은 살려둔다
      if (response.status >= 400 && response.status < 500) {
        const body: unknown = await response.json().catch(() => null);
        const code = isRecord(body) && typeof body.code === 'string' ? body.code : null;
        return { kind: 'rejected', status: response.status, code };
      }
      if (!response.ok) return { kind: 'unreachable', reason: `HTTP ${response.status}` };
      const value = parse(await response.json());
      if (value === null) return { kind: 'unreachable', reason: '응답 모양이 계약과 다름' };
      return { kind: 'ok', value };
    } catch (error) {
      return { kind: 'unreachable', reason: controller.signal.aborted ? `${timeoutMs}ms 안에 응답 없음` : String(error) };
    } finally {
      clearTimeout(timer);
    }
  }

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
