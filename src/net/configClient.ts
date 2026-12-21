import { type GameConfig, MIN_SERVER_CONFIG_VERSION, parseGameConfig } from '@/game/gameConfig';

import { joinUrl } from './apiBaseUrl';

export type FetchConfigResult =
  | { kind: 'updated'; config: GameConfig; etag: string | null }
  | { kind: 'not-modified' }
  | { kind: 'failed'; reason: string };

export type FetchConfigOptions = {
  /** 저장본의 ETag. 보내면 바뀌지 않았을 때 서버가 304를 준다 */
  etag?: string | null;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
};

const DEFAULT_TIMEOUT_MS = 3000;

/**
 * GET /config/game (CFG-01). 실패해도 던지지 않고 failed로 돌려준다.
 * 설정을 못 받아도 저장본·기본값으로 게임은 해야 하기 때문이다.
 */
export async function fetchGameConfig(
  baseUrl: string,
  { etag, timeoutMs = DEFAULT_TIMEOUT_MS, fetchFn = fetch }: FetchConfigOptions = {},
): Promise<FetchConfigResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (etag) headers['If-None-Match'] = etag;

    const response = await fetchFn(joinUrl(baseUrl, '/config/game'), {
      headers,
      signal: controller.signal,
    });

    if (response.status === 304) return { kind: 'not-modified' };
    if (!response.ok) return { kind: 'failed', reason: `HTTP ${response.status}` };

    const config = parseGameConfig(await response.json(), MIN_SERVER_CONFIG_VERSION);
    if (!config) return { kind: 'failed', reason: '응답 모양이 계약과 다름' };
    return { kind: 'updated', config, etag: response.headers.get('ETag') };
  } catch (error) {
    const reason = controller.signal.aborted ? `${timeoutMs}ms 안에 응답 없음` : String(error);
    return { kind: 'failed', reason };
  } finally {
    clearTimeout(timer);
  }
}
