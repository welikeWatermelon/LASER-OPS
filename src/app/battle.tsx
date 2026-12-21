import { Stack, useLocalSearchParams } from 'expo-router';

import { CameraBattleScreen } from '@/features/battle/CameraBattleScreen';

/** /battle?mode=story&stage=1-1 또는 /battle?mode=ranking */
export default function BattleRoute() {
  const { mode, stage } = useLocalSearchParams<{ mode?: string; stage?: string }>();
  return (
    <>
      {/* 전투 중 가장자리 스와이프로 빠져나가면 기록이 사라진다. 나가기는 그만두기 버튼으로만 */}
      <Stack.Screen options={{ gestureEnabled: false }} />
      <CameraBattleScreen mode={mode === 'story' && stage ? { kind: 'story', stageCode: stage } : { kind: 'ranking' }} />
    </>
  );
}
