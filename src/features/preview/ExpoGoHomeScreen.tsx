import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useGameConfig } from '@/features/config/GameConfigProvider';
import { describeSession, useSession } from '@/features/session/SessionProvider';
import { API_BASE_URL } from '@/net/apiBaseUrl';

const SOURCE_LABEL = { server: '서버', cache: '저장본', default: '기본값' } as const;

/**
 * Expo Go에서 보이는 첫 화면. AR(ViroReact)은 Expo Go에 없어서 열지 않고,
 * 서버 연결·게스트 계정·게임 설정이 제대로 되는지만 iPhone에서 확인한다.
 */
export function ExpoGoHomeScreen() {
  const insets = useSafeAreaInsets();
  const { state, retry } = useSession();
  const { config, source, fetchError, reload } = useGameConfig();

  const rows: [string, string][] = [
    ['서버', API_BASE_URL ?? '없음 (.env의 EXPO_PUBLIC_API_BASE_URL)'],
    ['계정', describeSession(state)],
    ['게임 설정', `v${config.version} · ${SOURCE_LABEL[source]}`],
    ['기본 무기', `${config.weapons[0].name} · 데미지 ${config.weapons[0].damage} · 탄창 ${config.weapons[0].magazineSize}`],
  ];
  if (state?.status === 'offline') rows.push(['연결 실패 이유', state.reason]);
  if (fetchError && API_BASE_URL) rows.push(['설정 실패 이유', fetchError]);

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 24, paddingLeft: insets.left + 24, paddingRight: insets.right + 24 }]}>
      <Text style={styles.title}>LASER OPS</Text>
      <Text style={styles.notice}>Expo Go 미리보기예요. AR 전투 화면은 개발 빌드(또는 Android 에뮬레이터)에서 열려요. 스토리 진행도·랭킹·1:1 대기실은 여기서 볼 수 있어요.</Text>

      <View style={styles.table}>
        {rows.map(([label, value]) => (
          <View key={label} style={styles.row}>
            <Text style={styles.label}>{label}</Text>
            <Text style={styles.value}>{value}</Text>
          </View>
        ))}
      </View>

      <Pressable
        accessibilityRole="button"
        onPress={() => {
          retry();
          void reload();
        }}
        style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
      >
        <Text style={styles.buttonLabel}>서버 다시 확인</Text>
      </Pressable>

      <View style={styles.menu}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/story')}
          style={({ pressed }) => [styles.menuButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.buttonLabel}>스토리</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/ranking')}
          style={({ pressed }) => [styles.menuButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.buttonLabel}>랭킹</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/duel')}
          style={({ pressed }) => [styles.menuButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.buttonLabel}>1:1 대결</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/settings')}
          style={({ pressed }) => [styles.menuButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.buttonLabel}>설정</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#05070a', gap: 16 },
  title: { color: '#ff3b3b', fontSize: 28, fontWeight: '800', letterSpacing: 2 },
  notice: { color: '#c9d1d9', fontSize: 14 },
  table: { gap: 8, padding: 16, borderRadius: 8, backgroundColor: '#11161d' },
  row: { flexDirection: 'row', gap: 12 },
  label: { width: 110, color: '#8b949e', fontSize: 14 },
  value: { flex: 1, color: '#f0f6fc', fontSize: 14 },
  button: { alignSelf: 'flex-start', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 8, backgroundColor: '#ff3b3b' },
  buttonPressed: { opacity: 0.7 },
  buttonLabel: { color: '#fff', fontSize: 16, fontWeight: '700' },
  menu: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 8 },
  menuButton: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 8, backgroundColor: '#1f2a36' },
});
