import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * 마지막으로 들어간 방 코드. 대기실을 제스처 등으로 그냥 떠나 서버에는 아직 방에 남아 있을 때,
 * 다른 방에 들어가려다 ALREADY_IN_OTHER_ROOM이 나면 이 방에서 먼저 나오게 한다.
 */
const KEY = 'laserops.lastRoomCode';

export const lastRoom = {
  async get(): Promise<string | null> {
    try {
      return await AsyncStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  async set(code: string | null) {
    try {
      if (code) await AsyncStorage.setItem(KEY, code);
      else await AsyncStorage.removeItem(KEY);
    } catch {
      // 기억 못 해도 동작에는 문제없다
    }
  },
};
