// expo-gl은 react-native-reanimated가 설치돼 있으면 불러와서 worklet용 GL 문맥을 준비한다 (GLWorkletContextManager.js).
// 우리 3D는 worklet을 쓰지 않는데, 이 때문에 reanimated·worklets 초기화(300여 개 모듈, UI 런타임 설치)가 3D와 같이 돌고
// iPhone(Expo Go)에서 "undefined is not a function"으로 3D 전체가 실패했다 (2026-12-22).
// metro.config.js가 expo-gl이 부르는 reanimated만 이 파일로 바꾼다. 일부러 던지면 expo-gl은 try/catch로 worklet 없이 간다.
throw new Error('expo-gl에는 reanimated를 연결하지 않아요 (3D는 worklet을 쓰지 않음)');
