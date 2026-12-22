import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { authorizedRequest } from '@/features/api';
import { lastRoom } from '@/features/duel/lastRoom';
import { useSession } from '@/features/session/SessionProvider';
import { colors, common } from '@/features/ui/theme';

import { HudThemePicker } from './HudThemePicker';
import { checkNickname, createAccountApi, describeAccountError } from '@/net/accountClient';

const accountApi = authorizedRequest ? createAccountApi(authorizedRequest) : null;

/**
 * 설정 화면: 전투 화면 테마(폰에 저장), 그리고 계정 부분인 닉네임 변경, 회원 탈퇴 (스토어 심사 필수).
 * 소셜 계정 연결은 애플·구글·카카오 SDK와 키가 생기면 붙인다 (서버 API는 준비됨).
 */
export function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { state, manager, setUser, startOver } = useSession();
  const user = state?.status === 'signed-in' ? state.user : null;
  const [draft, setDraft] = useState(user?.nickname ?? '');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  /** 탈퇴 확인창이 떠 있음 (두 번 띄우지 않게) */
  const confirmingRef = useRef(false);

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
      if (draft.trim() === user.nickname) return say('지금 쓰는 닉네임이에요', false);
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
    if (!user || busyRef.current || confirmingRef.current) return;
    confirmingRef.current = true;
    // 확인한 그 계정만 탈퇴한다 (그사이 계정이 바뀌면 보내지 않는다)
    const targetId = user.id;
    const warning = user?.isGuest
      ? '게스트 계정이라 탈퇴하면 기록을 되살릴 수 없어요. 랭킹·스토리 기록이 지워져요.'
      : '랭킹·스토리 기록이 지워지고, 같은 소셜 계정으로 다시 들어오면 새 계정이에요.';
    Alert.alert(
      '정말 탈퇴할까요?',
      warning,
      [
        { text: '취소', style: 'cancel', onPress: () => (confirmingRef.current = false) },
        {
          text: '탈퇴',
          style: 'destructive',
          onPress: () => {
            confirmingRef.current = false;
            void deleteAccount(targetId);
          },
        },
      ],
      { cancelable: true, onDismiss: () => (confirmingRef.current = false) },
    );
  };

  const deleteAccount = (targetId: string) =>
    guard(async () => {
      if (!accountApi) return;
      if (manager.currentUser?.id !== targetId) return say('계정이 바뀌어서 탈퇴하지 않았어요. 다시 확인해 주세요', true);
      const r = await accountApi.deleteAccount();
      if (r.kind === 'unreachable') return say('탈퇴가 됐는지 확인하지 못했어요. 연결을 확인하고 다시 눌러 주세요', true);
      if (r.kind === 'rejected' && r.status !== 401) return say(describeAccountError(r.code), true);
      // 401: 이미 탈퇴했다 (응답을 못 받은 앞 요청이 성공), 또는 로그인이 풀려 이 기기에서는 더 쓸 수 없다
      await lastRoom.set(null);
      await startOver(targetId);
      const done = r.kind === 'ok' ? '탈퇴했어요' : '이미 탈퇴했거나 로그인이 풀렸어요';
      AccessibilityInfo.announceForAccessibility(done);
      Alert.alert(done, r.kind === 'ok' ? '새 게스트로 다시 시작해요.' : '새 게스트로 다시 시작해요. 소셜 계정이었다면 다시 로그인해서 탈퇴됐는지 확인해 주세요.');
      router.replace('/');
    });

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 32, paddingLeft: insets.left + 20, paddingRight: insets.right + 20 },
      ]}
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

      {/* 폰 설정이라 계정·서버 연결과 상관없이 늘 보인다 */}
      <HudThemePicker />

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
              editable={!busy}
              returnKeyType="done"
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
              selectionColor={colors.accent}
              cursorColor={colors.accent}
              keyboardAppearance="dark"
              accessibilityLabel="닉네임"
              accessibilityHint="한글·영문·숫자·_로 2~12자. 게스트·탈퇴·운영자·admin으로 시작하거나 요원+숫자인 이름은 안 돼요"
              onSubmitEditing={() => void saveNickname()}
            />
            <Text style={styles.hint}>
              한글·영문·숫자·_로 2~12자. 게스트·탈퇴·운영자·admin으로 시작하거나 요원+숫자인 이름은 쓸 수 없어요. 1시간에 10번까지 바꿀 수 있어요.
            </Text>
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
              accessibilityHint="되돌릴 수 없어요"
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={confirmDelete}
              style={({ pressed }) => [common.buttonDanger, busy && common.buttonDisabled, pressed && common.buttonPressed]}
            >
              <Text style={common.buttonDangerLabel}>탈퇴하기</Text>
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
  input: { ...common.input, fontSize: 16, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8 },
  error: { color: colors.danger, fontSize: 14 },
  ok: { color: colors.success, fontSize: 14 },
});
