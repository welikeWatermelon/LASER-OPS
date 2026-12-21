import { Text, View } from 'react-native';

import { isExpoGo } from '@/features/runtime';
import { colors } from '@/features/ui/theme';

/**
 * 개발 빌드 전용: ViroReact AR 시험 화면 (진짜 AR로 갈아끼울 때 쓴다).
 * Expo Go에는 ViroReact가 없어서 import 문으로 쓰면 바로 멈추므로 require로 나눈다.
 */
export default function ArTest() {
  if (isExpoGo) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
        <Text style={{ color: colors.accent }}>AR 시험 화면은 개발 빌드에서만 열려요</Text>
      </View>
    );
  }
  const { SingleGameScreen } = require('@/features/single/SingleGameScreen') as typeof import('@/features/single/SingleGameScreen');
  return <SingleGameScreen />;
}
