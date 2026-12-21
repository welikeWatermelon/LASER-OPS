import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';

import { GameConfigProvider } from '@/features/config/GameConfigProvider';
import { SessionProvider } from '@/features/session/SessionProvider';
import { Scanlines } from '@/features/ui/Hud';
import { colors } from '@/features/ui/theme';

export default function RootLayout() {
  return (
    <SessionProvider>
      <GameConfigProvider>
        <StatusBar hidden />
        <View style={styles.root}>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
          {/* 야간 투시경 주사선: 모든 화면 위에, 터치는 통과 */}
          <Scanlines />
        </View>
      </GameConfigProvider>
    </SessionProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.background } });
