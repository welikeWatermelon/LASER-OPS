import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { GameConfigProvider } from '@/features/config/GameConfigProvider';

export default function RootLayout() {
  return (
    <GameConfigProvider>
      <StatusBar hidden />
      <Stack screenOptions={{ headerShown: false }} />
    </GameConfigProvider>
  );
}
