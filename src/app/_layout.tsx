import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';

import { GameConfigProvider } from '@/features/config/GameConfigProvider';
import { SessionProvider } from '@/features/session/SessionProvider';
import { Scanlines } from '@/features/ui/Hud';
import { HudThemeProvider, useHudTheme } from '@/features/ui/hudTheme';
import { colors } from '@/features/ui/theme';

export default function RootLayout() {
  return (
    <SessionProvider>
      <GameConfigProvider>
        <HudThemeProvider>
          <StatusBar hidden />
          <View style={styles.root}>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
            <RootScanlines />
          </View>
        </HudThemeProvider>
      </GameConfigProvider>
    </SessionProvider>
  );
}

/** 야간 투시경 주사선: 메뉴 화면 위에 (터치는 통과). 전투 화면은 HUD 테마가 야간 작전일 때만 */
function RootScanlines() {
  const pathname = usePathname();
  const { theme } = useHudTheme();
  if (pathname === '/battle' && theme.id !== 'nightOps') return null;
  return <Scanlines />;
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.background } });
