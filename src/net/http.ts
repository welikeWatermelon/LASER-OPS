import { joinUrl } from './apiBaseUrl';

/**
 * 서버 호출 결과. 던지지 않고 세 갈래로 돌려준다.
 * - ok: 성공
 * - rejected: 서버가 분명히 거절함 (4xx). code는 서버 에러 응답의 code
 * - unreachable: 서버에 못 닿음 (오프라인, 타임아웃, 5xx, 계약과 다른 응답)
 */
export type ApiResult<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'rejected'; status: number; code: string | null }
  | { kind: 'unreachable'; reason: string };

export type HttpOptions = { fetchFn?: typeof fetch; timeoutMs?: number };

export const DEFAULT_TIMEOUT_MS = 5000;

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
export const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** JSON API 한 번 부르기. 본문이 없는 응답(204)은 parse에 null을 넘긴다 */
export async function requestJson<T>(
  baseUrl: string,
  path: string,
  init: RequestInit,
  parse: (raw: unknown) => T | null,
  { fetchFn = fetch, timeoutMs = DEFAULT_TIMEOUT_MS }: HttpOptions = {},
): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(joinUrl(baseUrl, path), {
      ...init,
      headers: { Accept: 'application/json', ...(init.headers as Record<string, string> | undefined) },
      signal: controller.signal,
    });
    // 4xx는 서버가 분명히 거절한 것. 5xx는 서버 문제라 다시 시도할 수 있다
    if (response.status >= 400 && response.status < 500) {
      const body: unknown = await response.json().catch(() => null);
      const code = isRecord(body) && typeof body.code === 'string' ? body.code : null;
      return { kind: 'rejected', status: response.status, code };
    }
    if (!response.ok) return { kind: 'unreachable', reason: `HTTP ${response.status}` };
    const raw: unknown = response.status === 204 ? null : await response.json();
    const value = parse(raw);
    if (value === null) return { kind: 'unreachable', reason: '응답 모양이 계약과 다름' };
    return { kind: 'ok', value };
  } catch (error) {
    return { kind: 'unreachable', reason: controller.signal.aborted ? `${timeoutMs}ms 안에 응답 없음` : String(error) };
  } finally {
    clearTimeout(timer);
  }
}

/** [SessionManager.withAccessToken]과 같은 모양 (테스트에서 바꿔 끼운다) */
export type AccessTokenProvider = {
  withAccessToken<V>(call: (accessToken: string) => Promise<{ unauthorized: boolean; value: V }>): Promise<V | null>;
};

/**
 * 로그인이 필요한 API 호출. access token을 붙이고, 401이면 토큰을 새로 받아 한 번만 다시 부른다.
 * 토큰을 못 받으면(오프라인, 서버 없음) unreachable
 */
export function createAuthorizedRequest(baseUrl: string, session: AccessTokenProvider, options: HttpOptions = {}) {
  return async function authorized<T>(path: string, init: RequestInit, parse: (raw: unknown) => T | null): Promise<ApiResult<T>> {
    const result = await session.withAccessToken(async (token) => {
      const r = await requestJson(
        baseUrl,
        path,
        { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` } },
        parse,
        options,
      );
      return { unauthorized: r.kind === 'rejected' && r.status === 401, value: r };
    });
    return result ?? { kind: 'unreachable', reason: '로그인하지 못했어요' };
  };
}

export type AuthorizedRequest = ReturnType<typeof createAuthorizedRequest>;
