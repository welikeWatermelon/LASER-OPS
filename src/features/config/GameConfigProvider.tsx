import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { DEFAULT_GAME_CONFIG } from '@/config/defaultGameConfig';
import { API_BASE_URL } from '@/net/apiBaseUrl';
import { fetchGameConfig } from '@/net/configClient';
import { pickReloaded, type ResolvedGameConfig, resolveGameConfig } from '@/store/gameConfigStore';

/** 고른 설정 + 서버에서 다시 받기 */
export type GameConfigContextValue = ResolvedGameConfig & {
  /**
   * 서버에서 다시 받는다 (앱을 켤 때 서버가 아직 안 떠 있었거나, 서버에 더 새 버전이 있을 때).
   * 이미 받는 중이면 그 결과를 기다린다. 못 받으면 지금 설정을 그대로 쓴다
   */
  reload: () => Promise<void>;
};

const GameConfigContext = createContext<GameConfigContextValue | null>(null);

function resolveNow(): Promise<ResolvedGameConfig> {
  const baseUrl = API_BASE_URL;
  return resolveGameConfig({
    storage: AsyncStorage,
    defaults: DEFAULT_GAME_CONFIG,
    fetchRemote: baseUrl ? (etag) => fetchGameConfig(baseUrl, { etag }) : null,
  }).catch((error: unknown) => ({
    config: DEFAULT_GAME_CONFIG,
    source: 'default' as const,
    fetchError: String(error),
  }));
}

/** 앱이 켜질 때 설정을 한 번 고르고, 고를 때까지 로딩 화면을 보여준다 (CFG-02). 필요하면 다시 받는다 */
export function GameConfigProvider({ children }: { children: ReactNode }) {
  const [resolved, setResolved] = useState<ResolvedGameConfig | null>(null);
  const reloading = useRef<Promise<void> | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    let cancelled = false;
    mounted.current = true;
    void resolveNow().then((result) => {
      // 서버 주소를 안 정한 건 의도한 상태라 경고하지 않는다
      if (result.fetchError && API_BASE_URL) console.warn('[config] 서버 설정을 못 받았습니다:', result.fetchError);
      if (!cancelled) setResolved(result);
    });
    return () => {
      cancelled = true;
      mounted.current = false;
    };
  }, []);

  const reload = useCallback(() => {
    if (!reloading.current) {
      reloading.current = resolveNow()
        .then((result) => {
          if (result.fetchError && API_BASE_URL) console.warn('[config] 서버 설정을 다시 받지 못했습니다:', result.fetchError);
          if (!mounted.current) return;
          setResolved((current) => pickReloaded(current, result));
        })
        .finally(() => {
          reloading.current = null;
        });
    }
    return reloading.current;
  }, []);

  const value = useMemo(() => (resolved ? { ...resolved, reload } : null), [resolved, reload]);

  if (!resolved) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color="#3dff7a" />
        <Text style={styles.text}>설정 불러오는 중</Text>
      </View>
    );
  }
  return <GameConfigContext.Provider value={value}>{children}</GameConfigContext.Provider>;
}

export function useGameConfig(): GameConfigContextValue {
  const value = useContext(GameConfigContext);
  if (!value) throw new Error('useGameConfig는 GameConfigProvider 안에서만 쓸 수 있다');
  return value;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: '#020803' },
  text: { color: '#3dff7a', fontSize: 16, letterSpacing: 2 },
});
