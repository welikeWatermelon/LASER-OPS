import { useLocalSearchParams } from 'expo-router';

import { DuelLobbyScreen } from '@/features/duel/DuelLobbyScreen';

export default function DuelLobbyRoute() {
  const { code } = useLocalSearchParams<{ code: string }>();
  return <DuelLobbyScreen key={code} code={String(code)} />;
}
