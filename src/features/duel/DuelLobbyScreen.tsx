import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useGameConfig } from '@/features/config/GameConfigProvider';
import { colors, common } from '@/features/ui/theme';
import {
  BEST_OF_OPTIONS,
  type DuelSettings,
  describeRoomError,
  type LobbyPlayer,
  MAX_WAGER_LENGTH,
  ROUND_SECONDS_OPTIONS,
} from '@/net/roomClient';

import { DuelMatchHud } from './DuelMatchHud';
import { DuelResultScreen } from './DuelResultScreen';
import { lastRoom } from './lastRoom';
import { useRecoveredResult } from './useRecoveredResult';
import { roomApi } from './roomApi';
import { useDuelRoom } from './useDuelRoom';

const STATUS_LABEL = { connecting: '연결 중', connected: '실시간 연결됨', reconnecting: '다시 연결하는 중', stopped: '연결 끊음' } as const;

/**
 * 화면 17 1:1 대결방 (대기실). 내 카드와 상대 자리가 VS로 마주 보고, 방장은 규칙을 정하고, 둘 다 준비하면 시작된다.
 * 같은 실시간 연결로 경기 화면(HUD)과 결과 화면(화면 18)까지 이어서 보여준다. AR 카메라는 개발 빌드에서 붙인다.
 */
export function DuelLobbyScreen({ code }: { code: string }) {
  const insets = useSafeAreaInsets();
  const { config } = useGameConfig();
  const { snapshot, connection } = useDuelRoom(code);
  const { room, status, closed, lastError, match } = snapshot;
  const [actionError, setActionError] = useState<string | null>(null);
  const [weapon, setWeapon] = useState<string>(config.weapons[0]?.code ?? 'BASIC');
  /** 결과 화면을 닫은 경기 (복수전을 눌러 대기실로 돌아감) */
  const [dismissedMatch, setDismissedMatch] = useState<string | null>(null);
  // 끊긴 사이에 경기가 끝나 MATCH_END를 못 받았으면 서버에서 결과를 다시 읽는다
  const recovered = useRecoveredResult(room, match);
  const shown = match.result ? match : recovered;
  const exiting = useRef(false);

  const me = room?.players.find((p) => p.isMe) ?? null;
  const opponent = room?.players.find((p) => !p.isMe) ?? null;
  const isHost = me?.isHost === true;
  const waiting = room?.state === 'WAITING';

  const exit = async (callLeave: boolean) => {
    if (exiting.current) return;
    exiting.current = true;
    if (callLeave) await roomApi?.leave(code);
    await lastRoom.set(null);
    connection?.stop();
    router.replace('/');
  };

  const leave = () => {
    if (room?.state === 'PLAYING') {
      // 경기 중에 나가면 진다 (realtime.md FORFEIT)
      Alert.alert('경기를 포기할까요?', '경기 중에 나가면 지는 걸로 처리돼요.', [
        { text: '계속하기', style: 'cancel' },
        { text: '나가기', style: 'destructive', onPress: () => void exit(true) },
      ]);
      return;
    }
    void exit(true);
  };

  // 방이 닫히면 다시 연결하지 않는다
  useEffect(() => {
    if (closed) connection?.stop();
  }, [closed, connection]);

  // 결과 화면: 경기가 끝났고 아직 복수전으로 넘어가지 않았다
  if (shown?.result && shown.matchId !== dismissedMatch) {
    return (
      <DuelResultScreen
        code={code}
        match={shown}
        room={room}
        closed={closed}
        onRematched={() => setDismissedMatch(shown.matchId)}
        onExit={() => void exit(!closed)}
      />
    );
  }
  // 경기 화면
  if (room?.state === 'PLAYING' && match.info && match.matchId === room.matchId && !match.result && connection) {
    return <DuelMatchHud match={match} status={status} connection={connection} onForfeit={leave} />;
  }

  const share = () => {
    const link = room?.joinUrl ? `\n${room.joinUrl}` : '';
    void Share.share({ message: `LASER OPS 1:1 대결 초대! 방 코드 ${code}${link}` });
  };

  const change = async (patch: Partial<DuelSettings>) => {
    if (!roomApi) return;
    setActionError(null);
    const result = await roomApi.updateSettings(code, patch);
    if (result.kind === 'rejected') setActionError(describeRoomError(result.code));
    if (result.kind === 'unreachable') setActionError(`서버에 연결하지 못했어요 (${result.reason})`);
  };

  const toggleReady = () => {
    setActionError(null);
    const sent = me?.ready ? connection?.setReady(false) : connection?.setReady(true, weapon);
    if (!sent) setActionError('아직 실시간 연결이 안 됐어요. 잠시 후 다시 눌러 주세요');
  };

  const weaponName = (code: string | null) => (code ? (config.weapons.find((w) => w.code === code)?.name ?? code) : '-');

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 32, paddingLeft: insets.left + 20, paddingRight: insets.right + 20 }]}
    >
      <View style={styles.header}>
        <Pressable accessibilityRole="button" onPress={leave} hitSlop={12}>
          <Text style={styles.link}>나가기</Text>
        </Pressable>
        <Text style={[styles.status, status === 'connected' ? styles.statusOk : status === 'stopped' ? styles.statusDanger : styles.statusWarn]}>{STATUS_LABEL[status]}</Text>
      </View>

      <View style={styles.codeBox}>
        <Text style={styles.codeLabel}>방 코드</Text>
        <Text style={styles.code} accessibilityLabel={`방 코드 ${code.split('').join(' ')}`}>{code}</Text>
        <Pressable accessibilityRole="button" onPress={share} style={({ pressed }) => [common.buttonSecondary, pressed && common.buttonPressed]}>
          <Text style={common.buttonSecondaryLabel}>코드 보내기</Text>
        </Pressable>
      </View>

      {closed && (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>방장이 나가서 방이 닫혔어요.</Text>
          <Pressable accessibilityRole="button" onPress={() => void exit(false)} style={[common.button, styles.noticeButton]}>
            <Text style={common.buttonLabel}>처음으로</Text>
          </Pressable>
        </View>
      )}

      {room?.state === 'PLAYING' && (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>경기를 불러오는 중이에요…</Text>
        </View>
      )}
      {room?.state === 'FINISHED' && (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>경기가 끝났어요.</Text>
        </View>
      )}

      <View style={styles.versus}>
        <PlayerCard player={me} title="나" weaponName={weaponName} />
        <Text style={styles.vs}>VS</Text>
        <PlayerCard player={opponent} title="상대" weaponName={weaponName} />
      </View>

      {room && !closed && (
        <View style={styles.panel}>
          <Text style={styles.panelTitle}>대결 규칙 {isHost ? '(방장만 바꿀 수 있어요)' : ''}</Text>
          <WagerField value={room.settings.wager} editable={isHost && waiting} onSubmit={(wager) => void change({ wager })} />
          <Choice
            label="판 수"
            options={BEST_OF_OPTIONS.map((n) => ({ value: n, label: `${n}판 ${Math.floor(n / 2) + 1}선승` }))}
            value={room.settings.bestOf}
            enabled={isHost && waiting}
            onPick={(bestOf) => void change({ bestOf })}
          />
          <Choice
            label="한 판"
            options={ROUND_SECONDS_OPTIONS.map((n) => ({ value: n, label: `${n}초` }))}
            value={room.settings.roundSeconds}
            enabled={isHost && waiting}
            onPick={(roundSeconds) => void change({ roundSeconds })}
          />
          <View style={styles.switchRow}>
            <Text style={styles.fieldLabel}>스탯 통일</Text>
            <Switch
              value={room.settings.evenFooting}
              disabled={!(isHost && waiting)}
              onValueChange={(evenFooting) => void change({ evenFooting })}
              accessibilityLabel="스탯 통일"
            />
          </View>
        </View>
      )}

      {room && waiting && me && !closed && (
        <View style={styles.panel}>
          <Text style={styles.panelTitle}>무기 고르고 준비</Text>
          <View style={styles.chips}>
            {config.weapons.map((w) => (
              <Pressable
                key={w.code}
                accessibilityRole="radio"
                accessibilityState={{ selected: weapon === w.code, disabled: me.ready }}
                disabled={me.ready}
                onPress={() => setWeapon(w.code)}
                style={[styles.chip, weapon === w.code && styles.chipSelected]}
              >
                <Text style={styles.chipLabel}>{w.name}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={toggleReady}
            style={({ pressed }) => [me.ready ? common.buttonSecondary : common.button, styles.wide, pressed && common.buttonPressed]}
          >
            <Text style={[common.buttonLabel, me.ready && common.buttonSecondaryLabel]}>{me.ready ? '준비 풀기' : '준비'}</Text>
          </Pressable>
          <Text style={styles.hint}>둘 다 준비하면 바로 시작해요. 방장이 규칙을 바꾸면 준비가 풀려요.</Text>
        </View>
      )}

      {(actionError || lastError) && (
        <Pressable accessibilityRole="button" onPress={() => { setActionError(null); connection?.clearError(); }}>
          <Text style={styles.error}>{actionError ?? describeRoomError(lastError?.code ?? null)}</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

function PlayerCard({ player, title, weaponName }: { player: LobbyPlayer | null; title: string; weaponName: (c: string | null) => string }) {
  return (
    <View style={[styles.card, player?.ready && styles.cardReady]}>
      <Text style={styles.cardTitle}>{title}</Text>
      {player ? (
        <>
          <Text style={styles.cardName} numberOfLines={1}>
            {player.nickname}
          </Text>
          <Text style={styles.cardMeta}>{player.isHost ? '방장' : '참가자'}</Text>
          <Text style={[styles.cardMeta, player.ready && styles.readyText]}>{player.ready ? `준비 완료 · ${weaponName(player.weaponCode)}` : '준비 전'}</Text>
        </>
      ) : (
        <Text style={styles.cardMeta}>기다리는 중…</Text>
      )}
    </View>
  );
}

function WagerField({ value, editable, onSubmit }: { value: string; editable: boolean; onSubmit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  // 서버 값이 바뀌거나(다른 기기) 저장이 거절되면 서버 값으로 돌아간다
  useEffect(() => setDraft(value), [value]);
  const length = Array.from(draft.trim()).length;
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>
        내기 {editable ? `(${length}/${MAX_WAGER_LENGTH})` : ''}
      </Text>
      <TextInput
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          keyboardAppearance="dark"
        value={draft}
        editable={editable}
        onChangeText={setDraft}
        onEndEditing={() => {
          if (draft === value) return;
          onSubmit(draft);
          // 저장 결과는 ROOM_STATE로 온다. 거절되면 서버 값으로 되돌린다
          setDraft(value);
        }}
        maxLength={MAX_WAGER_LENGTH * 5}
        placeholder={editable ? '예: 설거지 일주일' : '내기 없음'}
        placeholderTextColor={colors.subtext}
        style={styles.input}
        accessibilityLabel="내기 내용"
      />
    </View>
  );
}

function Choice<T extends number>({
  label,
  options,
  value,
  enabled,
  onPick,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: number;
  enabled: boolean;
  onPick: (v: T) => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.chips}>
        {options.map((o) => (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: value === o.value, disabled: !enabled }}
            disabled={!enabled || value === o.value}
            onPress={() => onPick(o.value)}
            style={[styles.chip, value === o.value && styles.chipSelected, !enabled && value !== o.value && styles.chipDisabled]}
          >
            <Text style={styles.chipLabel}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { gap: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  link: { color: colors.subtext, fontSize: 15 },
  status: { fontSize: 12, fontWeight: '600' },
  statusOk: { color: colors.success },
  statusWarn: { color: colors.warn },
  statusDanger: { color: colors.danger },
  codeBox: { alignItems: 'center', gap: 8, padding: 16, borderRadius: 8, backgroundColor: colors.panel },
  codeLabel: { color: colors.subtext, fontSize: 13 },
  code: { color: colors.text, fontSize: 48, fontWeight: '800', letterSpacing: 12 },
  notice: { padding: 14, borderRadius: 8, backgroundColor: colors.panelHighlight, gap: 4 },
  noticeText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  noticeButton: { marginTop: 8 },
  versus: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  vs: { color: colors.danger, fontSize: 20, fontWeight: '900' },
  card: { flex: 1, minHeight: 110, padding: 12, borderRadius: 8, backgroundColor: colors.panel, gap: 4, borderWidth: 1, borderColor: colors.panel },
  cardReady: { borderColor: colors.success },
  cardTitle: { color: colors.subtext, fontSize: 12 },
  cardName: { color: colors.text, fontSize: 16, fontWeight: '700' },
  cardMeta: { color: colors.subtext, fontSize: 12 },
  readyText: { color: colors.success },
  panel: { padding: 16, borderRadius: 8, backgroundColor: colors.panel, gap: 12 },
  panelTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  field: { gap: 6 },
  fieldLabel: { color: colors.subtext, fontSize: 13 },
  input: { ...common.input, fontSize: 15, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { ...common.outlined, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: colors.background },
  chipSelected: common.selected,
  chipDisabled: { opacity: 0.4 },
  chipLabel: { color: colors.text, fontSize: 13, fontWeight: '600' },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  wide: { alignSelf: 'stretch', alignItems: 'center' },
  hint: { color: colors.subtext, fontSize: 12 },
  error: { color: colors.danger, fontSize: 14 },
});
