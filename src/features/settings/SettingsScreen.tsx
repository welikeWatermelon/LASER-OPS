import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { authorizedRequest } from '@/features/api';
import { useSession } from '@/features/session/SessionProvider';
import { colors, common } from '@/features/ui/theme';
import { checkNickname, createAccountApi, describeAccountError } from '@/net/accountClient';

const accountApi = authorizedRequest ? createAccountApi(authorizedRequest) : null;

/**
 * 설정 화면의 계정 부분: 닉네임 변경, 회원 탈퇴 (스토어 심사 필수).
 * 소셜 계정 연결은 애플·구글·카카오 SDK와 키가 생기면 붙인다 (서버 API는 준비됨).
 */
export function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { state, setUser, startOver } = useSession();
  const user = state?.status === 'signed-in' ? state.user : null;
  const [draft, setDraft] = useState(user?.nickname ?? '');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    if (user) setDraft(user.nickname);
  }, [user?.nickname]); // eslint-disable-line react-hooks/exhaustive-deps

  const guard = async (task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const say = (text: string, error: boolean) => {
    setMessage({ text, error });
    AccessibilityInfo.announceForAccessibility(text);
  };

  const saveNickname = () =>
    guard(async () => {
      if (!accountApi || !user) return;
      const checked = checkNickname(draft);
      if (!checked.ok) return say(checked.reason, true);
      if (checked.value === user.nickname) return say('지금 쓰는 닉네임이에요', false);
      const r = await accountApi.changeNickname(checked.value);
      if (r.kind === 'ok') {
        setUser(r.value);
        say('닉네임을 바꿨어요', false);
      } else if (r.kind === 'rejected') {
        say(describeAccountError(r.code), true);
      } else {
        say(`서버에 연결하지 못했어요 (${r.reason})`, true);
      }
    });

  const confirmDelete = () => {
    const warning = user?.isGuest
      ? '게스트 계정이라 탈퇴하면 기록을 되살릴 수 없어요. 랭킹·스토리 기록이 지워져요.'
      : '랭킹·스토리 기록이 지워지고, 같은 소셜 계정으로 다시 들어오면 새 계정이에요.';
    Alert.alert('정말 탈퇴할까요?', warning, [
      { text: '취소', style: 'cancel' },
      { text: '탈퇴', style: 'destructive', onPress: () => void deleteAccount() },
    ]);
  };

  const deleteAccount = () =>
    guard(async () => {
      if (!accountApi) return;
      const r = await accountApi.deleteAccount();
      if (r.kind !== 'ok') {
        return say(r.kind === 'rejected' ? describeAccountError(r.code) : `서버에 연결하지 못했어요 (${r.reason})`, true);
      }
      await startOver();
      AccessibilityInfo.announceForAccessibility('탈퇴했어요');
      Alert.alert('탈퇴했어요', '새 게스트로 다시 시작해요.');
      router.replace('/');
    });

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 32, paddingLeft: insets.left + 20, paddingRight: insets.right + 20 }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.link}>뒤로</Text>
        </Pressable>
        <Text style={common.heading} accessibilityRole="header">
          설정
        </Text>
        <View style={styles.headerSlot} />
      </View>

      {!user ? (
        <Text style={styles.hint}>계정을 확인하는 중이거나 서버에 연결하지 못했어요.</Text>
      ) : (
        <>
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>계정</Text>
            <Text style={styles.meta}>{user.isGuest ? '게스트 계정 (이 기기에만 있어요)' : '소셜 계정 연결됨'}</Text>
            {user.isGuest && <Text style={styles.hint}>애플·구글·카카오 계정 연결은 곧 붙여요. 연결하면 기록을 다른 기기에서도 이어갈 수 있어요.</Text>}
          </View>

          <View style={styles.panel}>
            <Text style={styles.panelTitle}>닉네임</Text>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              maxLength={24}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
              accessibilityLabel="닉네임"
              accessibilityHint="한글·영문·숫자·_로 2~12자"
              onSubmitEditing={() => void saveNickname()}
            />
            <Text style={styles.hint}>한글·영문·숫자·_로 2~12자. 1시간에 10번까지 바꿀 수 있어요.</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={() => void saveNickname()}
              style={({ pressed }) => [common.button, busy && common.buttonDisabled, pressed && common.buttonPressed]}
            >
              <Text style={common.buttonLabel}>저장</Text>
            </Pressable>
          </View>

          {message && <Text style={message.error ? styles.error : styles.ok}>{message.text}</Text>}

          <View style={styles.panel}>
            <Text style={styles.panelTitle}>회원 탈퇴</Text>
            <Text style={styles.hint}>닉네임과 싱글 기록(랭킹·스토리)이 지워져요. 1:1 경기 기록은 상대의 전적이라 "탈퇴한 사용자"로 남아요.</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={confirmDelete}
              style={({ pressed }) => [common.buttonSecondary, styles.danger, busy && common.buttonDisabled, pressed && common.buttonPressed]}
            >
              <Text style={common.buttonLabel}>탈퇴하기</Text>
            </Pressable>
          </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { gap: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerSlot: { width: 32 },
  link: { color: colors.subtext, fontSize: 15 },
  panel: { padding: 16, borderRadius: 8, backgroundColor: colors.panel, gap: 10 },
  panelTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  meta: { color: colors.muted, fontSize: 14 },
  hint: { color: colors.subtext, fontSize: 13 },
  input: { color: colors.text, fontSize: 16, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, backgroundColor: colors.background },
  danger: { borderWidth: 1, borderColor: colors.accent },
  error: { color: colors.accent, fontSize: 14 },
  ok: { color: colors.success, fontSize: 14 },
});
