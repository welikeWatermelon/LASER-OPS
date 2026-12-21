import Constants, { ExecutionEnvironment } from 'expo-constants';

/**
 * App Store의 Expo Go 앱 안에서 돌고 있는지. Expo Go에는 ViroReact(네이티브 AR)가 없으므로
 * 이때는 AR 화면 모듈을 아예 불러오지 않는다. 개발 빌드·출시 빌드에서는 false.
 */
export const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
