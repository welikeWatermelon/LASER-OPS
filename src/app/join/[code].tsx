import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { roomApi } from '@/features/duel/roomApi';
import { colors, common } from '@/features/ui/theme';
import { describeRoomError } from '@/net/roomClient';

/**
 * QR·카톡 링크(laserops://join/{code})로 열렸을 때 바로 들어간다 (rooms.md joinUrl).
 * Expo Go는 이 주소로 열리지 않으므로 개발 빌드에서 쓴다.
 */
export default function JoinByLink() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const target = String(code);
    if (!/^[0-9]{4}$/.test(target)) return setError('링크의 방 코드가 올바르지 않아요');
    if (!roomApi) return setError('서버 주소가 없어요');
    void roomApi.join(target).then((result) => {
      if (result.kind === 'ok') router.replace(`/duel/${target}`);
      else setError(result.kind === 'rejected' ? describeRoomError(result.code) : `서버에 연결하지 못했어요 (${result.reason})`);
    });
  }, [code]);

  return (
    <View style={styles.screen}>
      {error ? (
        <>
          <Text style={common.body}>{error}</Text>
          <Pressable accessibilityRole="button" onPress={() => router.replace('/')} style={common.button}>
            <Text style={common.buttonLabel}>처음으로</Text>
          </Pressable>
        </>
      ) : (
        <ActivityIndicator accessibilityLabel="방에 들어가는 중" color={colors.accent} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
});
