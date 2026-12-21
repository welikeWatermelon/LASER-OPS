import { type GameConfig, MIN_SERVER_CONFIG_VERSION, parseGameConfig } from '@/game/gameConfig';
import type { FetchConfigResult } from '@/net/configClient';

/** AsyncStorage와 같은 모양. 테스트에서는 메모리 구현을 넣는다 */
export type KeyValueStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

export type ConfigSource = 'server' | 'cache' | 'default';

export type ResolvedGameConfig = {
  config: GameConfig;
  source: ConfigSource;
  /** 서버에서 못 받았을 때 이유 (화면 디버그용) */
  fetchError?: string;
};

type CachedConfig = { config: GameConfig; etag: string | null };

export const CONFIG_STORAGE_KEY = 'laserops.gameConfig.v1';

/** 저장소가 응답하지 않아도 로딩 화면에 갇히지 않게 하는 한도 */
const STORAGE_TIMEOUT_MS = 2000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`저장소가 ${ms}ms 안에 응답하지 않음`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function loadCached(storage: KeyValueStorage): Promise<CachedConfig | null> {
  try {
    const raw = await withTimeout(storage.getItem(CONFIG_STORAGE_KEY), STORAGE_TIMEOUT_MS);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { config, etag } = parsed as { config?: unknown; etag?: unknown };
    // 저장본은 서버에서 받은 것만 있으므로 서버 규칙(version ≥ 1)으로 검사
    const valid = parseGameConfig(config, MIN_SERVER_CONFIG_VERSION);
    // 깨진 저장본은 없는 것으로 친다. 다음에 서버에서 받으면 덮어쓴다
    if (!valid) return null;
    return { config: valid, etag: typeof etag === 'string' ? etag : null };
  } catch {
    return null;
  }
}

async function saveCached(storage: KeyValueStorage, cached: CachedConfig): Promise<void> {
  try {
    await withTimeout(storage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cached)), STORAGE_TIMEOUT_MS);
  } catch {
    // 저장에 실패해도 이번 실행에는 받은 설정을 쓴다
  }
}

/**
 * 게임 설정을 고른다 (CFG-02). 순서는 docs/contracts/game-config.md
 * 1. 서버 200 → 저장하고 사용   2. 서버 304 → 저장본
 * 3. 서버 실패 → 저장본          4. 저장본도 없으면 → 앱 기본값
 *
 * fetchRemote가 null이면 서버 주소가 설정되지 않은 것이라 서버를 건너뛴다.
 */
export async function resolveGameConfig({
  storage,
  defaults,
  fetchRemote,
}: {
  storage: KeyValueStorage;
  defaults: GameConfig;
  fetchRemote: ((etag: string | null) => Promise<FetchConfigResult>) | null;
}): Promise<ResolvedGameConfig> {
  const cached = await loadCached(storage);
  const fallback = (fetchError?: string): ResolvedGameConfig =>
    cached
      ? { config: cached.config, source: 'cache', fetchError }
      : { config: defaults, source: 'default', fetchError };

  if (!fetchRemote) return fallback('서버 주소 없음 (EXPO_PUBLIC_API_BASE_URL)');

  const result = await fetchRemote(cached?.etag ?? null);
  switch (result.kind) {
    case 'updated':
      await saveCached(storage, { config: result.config, etag: result.etag });
      return { config: result.config, source: 'server' };
    case 'not-modified':
      return fallback();
    case 'failed':
      return fallback(result.reason);
  }
}

/**
 * 다시 받은 결과를 쓸지 고른다. 서버에서 받았으면 그 값, 처음에 기본값만 있었는데 저장본을 읽었으면 저장본,
 * 그 밖(서버 실패·304)은 지금 설정을 그대로 둔다 (저장본으로 바뀌어 버전이 내려가지 않게).
 * 바뀐 게 없으면 같은 객체를 돌려줘 화면이 다시 그려지지 않게 한다
 */
export function pickReloaded(current: ResolvedGameConfig | null, result: ResolvedGameConfig): ResolvedGameConfig {
  if (!current || result.source === 'server' || (current.source === 'default' && result.source === 'cache')) return result;
  return current.fetchError === result.fetchError ? current : { ...current, fetchError: result.fetchError };
}
