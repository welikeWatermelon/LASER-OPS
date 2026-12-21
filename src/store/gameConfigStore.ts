import { type GameConfig, parseGameConfig } from '@/game/gameConfig';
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

async function loadCached(storage: KeyValueStorage): Promise<CachedConfig | null> {
  try {
    const raw = await storage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { config, etag } = parsed as { config?: unknown; etag?: unknown };
    const valid = parseGameConfig(config);
    // 깨진 저장본은 없는 것으로 친다. 다음에 서버에서 받으면 덮어쓴다
    if (!valid) return null;
    return { config: valid, etag: typeof etag === 'string' ? etag : null };
  } catch {
    return null;
  }
}

async function saveCached(storage: KeyValueStorage, cached: CachedConfig): Promise<void> {
  try {
    await storage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cached));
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
