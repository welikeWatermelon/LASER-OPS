import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { DEFAULT_GAME_CONFIG } from '@/config/defaultGameConfig';
import { fetchGameConfig } from '@/net/configClient';
import { type ResolvedGameConfig, resolveGameConfig } from '@/store/gameConfigStore';

/** 예: http://192.168.0.10:8080 (PC의 LAN IP). 비어 있으면 서버 없이 저장본·기본값을 쓴다 */
const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL?.trim() || null;

const GameConfigContext = createContext<ResolvedGameConfig | null>(null);

/** 앱이 켜질 때 설정을 한 번 고르고, 고를 때까지 로딩 화면을 보여준다 (CFG-02) */
export function GameConfigProvider({ children }: { children: ReactNode }) {
  const [resolved, setResolved] = useState<ResolvedGameConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    resolveGameConfig({
      storage: AsyncStorage,
      defaults: DEFAULT_GAME_CONFIG,
      fetchRemote: API_BASE_URL ? (etag) => fetchGameConfig(API_BASE_URL, { etag }) : null,
    })
      .catch((error: unknown) => ({
        config: DEFAULT_GAME_CONFIG,
        source: 'default' as const,
        fetchError: String(error),
      }))
      .then((result) => {
        // 서버 주소를 안 정한 건 의도한 상태라 경고하지 않는다
        if (result.fetchError && API_BASE_URL) console.warn('[config] 서버 설정을 못 받았습니다:', result.fetchError);
        if (!cancelled) setResolved(result);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!resolved) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color="#fff" />
        <Text style={styles.text}>설정 불러오는 중</Text>
      </View>
    );
  }
  return <GameConfigContext.Provider value={resolved}>{children}</GameConfigContext.Provider>;
}

export function useGameConfig(): ResolvedGameConfig {
  const value = useContext(GameConfigContext);
  if (!value) throw new Error('useGameConfig는 GameConfigProvider 안에서만 쓸 수 있다');
  return value;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: '#000' },
  text: { color: '#fff', fontSize: 16 },
});
