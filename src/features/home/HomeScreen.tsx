import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useGameConfig } from '@/features/config/GameConfigProvider';
import { isExpoGo } from '@/features/runtime';
import { useSession } from '@/features/session/SessionProvider';
import { Brackets, LogLine, RecBadge } from '@/features/ui/Hud';
import { colors, common, fonts } from '@/features/ui/theme';
import { API_BASE_URL } from '@/net/apiBaseUrl';

const SOURCE_LABEL = { server: 'SERVER', cache: 'CACHE', default: 'DEFAULT' } as const;

/** 화면 2 메인: 싱글 / 멀티 두 갈래. 서버·계정·설정 상태는 터미널 로그처럼 작게 */
export function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { state, retry } = useSession();
  const { config, source, fetchError, reload } = useGameConfig();

  const account =
    state === null
      ? '계정 확인 중'
      : state.status === 'signed-in'
        ? `${state.user.nickname}${state.user.isGuest ? ' (게스트)' : ''}`
        : state.status === 'no-server'
          ? '서버 없이'
          : '오프라인';
  const serverOk = state?.status === 'signed-in' && source === 'server';

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24, paddingLeft: insets.left + 24, paddingRight: insets.right + 24 }]}
    >
      <View style={styles.header}>
        <View style={styles.titleBlock}>
          <Text style={common.title} accessibilityRole="header">
            LASER OPS
          </Text>
          <Text style={styles.subtitle}>{'// TACTICAL AR · 폰 카메라가 전장이 돼요'}</Text>
        </View>
        <View style={styles.headerRight}>
          <RecBadge />
          <Pressable accessibilityRole="button" accessibilityLabel="설정" onPress={() => router.push('/settings')} hitSlop={12} style={styles.settings}>
            <Text style={styles.settingsLabel}>설정</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.modes}>
        <ModeCard code="SINGLE" title="싱글" lines={['스토리 · 스테이지 클리어', '랭킹 · 60초 타임어택']} onPress={() => router.push('/single')} />
        <ModeCard code="MULTI" title="멀티" lines={['1:1 대결 · 내기 한 판', '팀전 · 준비 중']} onPress={() => router.push('/multi')} />
      </View>

      <View style={styles.status}>
        <LogLine tone={state?.status === 'signed-in' ? 'normal' : 'warn'}>{`AGENT  ${account}`}</LogLine>
        <LogLine tone={serverOk ? 'normal' : 'warn'}>{`LINK   ${__DEV__ ? (API_BASE_URL ?? '서버 없음') : serverOk ? 'ONLINE' : 'OFFLINE'}`}</LogLine>
        <LogLine tone={source === 'server' ? 'normal' : 'warn'}>
          {`CONFIG v${config.version} · ${SOURCE_LABEL[source]}${fetchError && API_BASE_URL ? ` · ${fetchError}` : ''}`}
        </LogLine>
        {state?.status === 'offline' && <LogLine tone="danger">{`ERROR  ${state.reason}`}</LogLine>}
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            retry();
            void reload();
          }}
          style={({ pressed }) => [common.buttonSecondary, styles.retry, pressed && common.buttonPressed]}
        >
          <Text style={styles.retryLabel}>서버 다시 확인</Text>
        </Pressable>
        {__DEV__ && !isExpoGo && (
          <Pressable accessibilityRole="button" onPress={() => router.push('/ar-test')} style={({ pressed }) => [common.buttonSecondary, styles.retry, pressed && common.buttonPressed]}>
            <Text style={styles.retryLabel}>AR TEST (개발 빌드)</Text>
          </Pressable>
        )}
      </View>
    </ScrollView>
  );
}

/** 모드 카드: 조준경 괄호 틀 + 코드명 + 한글 이름 + 설명 줄 */
export function ModeCard({
  code,
  title,
  lines,
  onPress,
  disabled,
  badge,
}: {
  code: string;
  title: string;
  lines: string[];
  onPress: () => void;
  disabled?: boolean;
  badge?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${lines.join('. ')}${badge ? `. ${badge}` : ''}`}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.card, disabled && styles.cardDisabled, pressed && common.buttonPressed]}
    >
      <Brackets color={disabled ? colors.line : colors.accent} />
      <Text style={styles.cardCode}>{code}</Text>
      <Text style={styles.cardTitle}>{title}</Text>
      {lines.map((line) => (
        <Text key={line} style={styles.cardLine}>
          {line}
        </Text>
      ))}
      {badge && <Text style={styles.badge}>{badge}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { gap: 20 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  titleBlock: { gap: 4 },
  subtitle: { color: colors.subtext, fontSize: 13, fontFamily: fonts.mono },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  settings: { paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: colors.line, borderRadius: 4 },
  settingsLabel: { color: colors.muted, fontSize: 14 },
  modes: { flexDirection: 'row', gap: 16 },
  card: { flex: 1, minHeight: 150, padding: 20, gap: 6, backgroundColor: colors.panel },
  cardDisabled: { opacity: 0.5 },
  cardCode: { color: colors.subtext, fontSize: 12, fontFamily: fonts.mono, letterSpacing: 3 },
  cardTitle: { color: colors.accent, fontSize: 30, fontWeight: '800' },
  cardLine: { color: colors.muted, fontSize: 14 },
  badge: { color: colors.warn, fontSize: 12, fontFamily: fonts.mono, marginTop: 4 },
  status: { gap: 4, padding: 12, borderLeftWidth: 2, borderLeftColor: colors.line },
  retry: { marginTop: 8, paddingVertical: 8 },
  retryLabel: { color: colors.muted, fontSize: 13 },
});
