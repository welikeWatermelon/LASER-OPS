import { isExpoGo } from '@/features/runtime';

/**
 * Expo Go에는 ViroReact가 없어서, AR 화면 모듈은 Expo Go가 아닐 때만 불러온다.
 * import 문으로 쓰면 Expo Go에서도 모듈이 실행돼 바로 멈추므로 require로 나눈다.
 */
export default function Index() {
  if (isExpoGo) {
    const { ExpoGoHomeScreen } = require('@/features/preview/ExpoGoHomeScreen') as typeof import('@/features/preview/ExpoGoHomeScreen');
    return <ExpoGoHomeScreen />;
  }
  const { SingleGameScreen } = require('@/features/single/SingleGameScreen') as typeof import('@/features/single/SingleGameScreen');
  return <SingleGameScreen />;
}
