import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { GameConfigProvider } from '@/features/config/GameConfigProvider';
import { SessionProvider } from '@/features/session/SessionProvider';

export default function RootLayout() {
  return (
    <SessionProvider>
      <GameConfigProvider>
        <StatusBar hidden />
        <Stack screenOptions={{ headerShown: false }} />
      </GameConfigProvider>
    </SessionProvider>
  );
}
