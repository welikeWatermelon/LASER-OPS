import { useLocalSearchParams } from 'expo-router';

import { CameraBattleScreen } from '@/features/battle/CameraBattleScreen';

/** /battle?mode=story&stage=1-1 또는 /battle?mode=ranking */
export default function BattleRoute() {
  const { mode, stage } = useLocalSearchParams<{ mode?: string; stage?: string }>();
  if (mode === 'story' && stage) return <CameraBattleScreen mode={{ kind: 'story', stageCode: stage }} />;
  return <CameraBattleScreen mode={{ kind: 'ranking' }} />;
}
