import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, common } from '@/features/ui/theme';
import type { ApiResult } from '@/net/http';
import { describeRoomError, type LobbyRoom } from '@/net/roomClient';

import { lastRoom } from './lastRoom';
import { roomApi } from './roomApi';

/** 화면 12/17 들어가기: 대결방 만들기 또는 4자리 코드로 들어가기 */
export function DuelEntryScreen() {
  const insets = useSafeAreaInsets();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 빠르게 두 번 눌러도 한 번만 보낸다 (상태값은 다음 그리기 전까지 바뀌지 않으므로 ref로 막는다) */
  const inFlight = useRef(false);

  const run = async (task: () => Promise<ApiResult<LobbyRoom>>) => {
    if (!roomApi) return setError('서버 주소가 없어요 (.env의 EXPO_PUBLIC_API_BASE_URL)');
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    let result = await task();
    // 전에 있던 방에서 나오지 않고 떠났다면, 그 방에서 나온 뒤 한 번만 다시 시도한다
    if (result.kind === 'rejected' && result.code === 'ALREADY_IN_OTHER_ROOM') {
      const previous = await lastRoom.get();
      if (previous) {
        await roomApi.leave(previous);
        await lastRoom.set(null);
        result = await task();
      }
    }
    inFlight.current = false;
    setBusy(false);
    if (result.kind === 'ok') router.replace(`/duel/${result.value.code}`);
    else if (result.kind === 'rejected') setError(describeRoomError(result.code));
    else setError(`서버에 연결하지 못했어요 (${result.reason})`);
  };

  const validCode = /^[0-9]{4}$/.test(code);

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 16, paddingLeft: insets.left + 24, paddingRight: insets.right + 24 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={() => router.back()} hitSlop={12}>
        <Text style={styles.back}>‹ 뒤로</Text>
      </Pressable>
      <Text style={common.title}>1:1 대결</Text>
      <Text style={common.body}>방을 만들어 코드를 보내거나, 받은 코드로 들어가요.</Text>

      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void run(() => roomApi!.create())}
        style={({ pressed }) => [common.button, styles.wide, pressed && common.buttonPressed, busy && common.buttonDisabled]}
      >
        <Text style={common.buttonLabel}>방 만들기</Text>
      </Pressable>

      <View style={styles.joinBox}>
        <Text style={styles.label}>코드로 들어가기</Text>
        <TextInput
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          keyboardAppearance="dark"
          value={code}
          onChangeText={(text) => setCode(text.replace(/[^0-9]/g, '').slice(0, 4))}
          keyboardType="number-pad"
          maxLength={4}
          placeholder="0000"
          placeholderTextColor={colors.subtext}
          style={styles.codeInput}
          accessibilityLabel="방 코드 4자리"
        />
        <Pressable
          accessibilityRole="button"
          disabled={busy || !validCode}
          onPress={() => void run(() => roomApi!.join(code))}
          style={({ pressed }) => [common.buttonSecondary, styles.wide, pressed && common.buttonPressed, (busy || !validCode) && common.buttonDisabled]}
        >
          <Text style={common.buttonSecondaryLabel}>들어가기</Text>
        </Pressable>
      </View>

      {busy && <ActivityIndicator accessibilityLabel="처리 중" color={colors.accent} />}
      {error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, gap: 16 },
  back: { color: colors.subtext, fontSize: 15 },
  wide: { alignSelf: 'stretch', alignItems: 'center' },
  joinBox: { gap: 12, padding: 16, borderRadius: 8, backgroundColor: colors.panel },
  label: { color: colors.subtext, fontSize: 13 },
  codeInput: { ...common.input, fontSize: 36, fontWeight: '800', letterSpacing: 16, textAlign: 'center', paddingVertical: 8, borderRadius: 8 },
  error: { color: colors.danger, fontSize: 14 },
});
