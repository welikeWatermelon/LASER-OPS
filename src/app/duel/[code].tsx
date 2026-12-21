import { Stack, useLocalSearchParams } from 'expo-router';

import { DuelLobbyScreen } from '@/features/duel/DuelLobbyScreen';

export default function DuelLobbyRoute() {
  const { code } = useLocalSearchParams<{ code: string }>();
  return (
    <>
      {/* 밀어서 뒤로 가면 서버에는 방에 남는다. 나가기 버튼으로만 나가게 한다 */}
      <Stack.Screen options={{ gestureEnabled: false }} />
      <DuelLobbyScreen key={code} code={String(code)} />
    </>
  );
}
