import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { DuelMatchView } from '@/game/duelMatch';
import { accuracy } from '@/net/matchClient';
import { describeRoomError, type LobbyRoom } from '@/net/roomClient';
import { colors, common } from '@/features/ui/theme';

import { END_REASON } from './DuelMatchHud';
import { matchApi, roomApi } from './roomApi';

/** MATCH_SAVED가 이만큼 안 오면 GET /matches/{id}로 읽는다 (realtime.md). 실패하면 몇 번 더 */
const SAVED_FALLBACK_MS = 4000;
const SAVED_RETRIES = 3;

type Record3 = { wins: number; losses: number; draws: number };

/**
 * 화면 18 1:1 결과. 승패·점수·내기·명중률·둘의 전적, 결과 공유, 복수전, 나가기.
 * 승패와 숫자는 서버가 보낸 MATCH_END·MATCH_SAVED(없으면 GET /matches/{id})만 쓴다.
 */
export function DuelResultScreen({
  code,
  match,
  room,
  closed,
  onRematched,
  onExit,
}: {
  code: string;
  match: DuelMatchView;
  room: LobbyRoom | null;
  /** 방장이 나가 방이 닫힘 (복수전 불가) */
  closed: boolean;
  onRematched: () => void;
  onExit: () => void;
}) {
  const insets = useSafeAreaInsets();
  const result = match.result;
  const [record, setRecord] = useState<Record3 | null>(match.saved?.headToHead ?? null);
  const [recordFailed, setRecordFailed] = useState(false);
  const pressing = useRef(false);
  const [shareUrl, setShareUrl] = useState<string | null>(match.saved?.shareUrl ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (match.saved) {
      setRecord(match.saved.headToHead);
      setShareUrl(match.saved.shareUrl);
      return;
    }
    const matchId = match.matchId;
    if (!matchId || !matchApi) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const attempt = (left: number) => {
      timer = setTimeout(() => {
        void matchApi?.result(matchId).then((r) => {
          if (cancelled) return;
          if (r.kind === 'ok') {
            setRecord(r.value.headToHead);
            setShareUrl(r.value.shareUrl);
          } else if (left > 1) {
            attempt(left - 1);
          } else {
            setRecordFailed(true);
          }
        });
      }, SAVED_FALLBACK_MS);
    };
    attempt(SAVED_RETRIES);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [match.saved, match.matchId]);

  if (!result || !match.info) return null;
  const { info } = match;
  const myAccuracy = accuracy(result.stats.me.shots, result.stats.me.hits);
  const title = result.winner === 'ME' ? '승리!' : result.winner === 'OPPONENT' ? '패배' : '무승부';
  const wager = result.wager.trim();
  const wagerLine = wager
    ? result.winner === 'ME'
      ? `내기: ${wager} → ${info.opponent.nickname} 몫`
      : result.winner === 'OPPONENT'
        ? `내기: ${wager} → 내 몫`
        : `내기: ${wager} → 무승부`
    : null;
  const opponentLeft = !closed && room !== null && !room.players.some((p) => !p.isMe);
  const opponentWantsRematch = !closed && room?.state === 'WAITING';

  const rematch = async () => {
    if (!roomApi || pressing.current || closed) return;
    pressing.current = true;
    setBusy(true);
    setError(null);
    const r = await roomApi.rematch(code);
    pressing.current = false;
    setBusy(false);
    if (r.kind === 'ok') onRematched();
    else if (r.kind === 'rejected') setError(describeRoomError(r.code));
    else setError(`서버에 연결하지 못했어요 (${r.reason})`);
  };

  const exit = () => {
    if (pressing.current) return;
    pressing.current = true;
    onExit();
  };

  const share = () => {
    const line = `LASER OPS 1:1 ${info.me.nickname} ${result.score.me} : ${result.score.opponent} ${info.opponent.nickname}`;
    const verdict = result.winner === 'ME' ? '내가 이겼다!' : result.winner === 'OPPONENT' ? '복수전 간다' : '무승부';
    void Share.share({ message: [line, verdict, wager ? `내기: ${wager}` : null, shareUrl].filter(Boolean).join('\n') });
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 32, paddingLeft: insets.left + 20, paddingRight: insets.right + 20 }]}
    >
      <Text style={[styles.title, result.winner === 'ME' && styles.win, result.winner === 'OPPONENT' && styles.lose]} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.reason}>{END_REASON[result.reason]}</Text>

      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.name} numberOfLines={1}>
            {info.me.nickname}
          </Text>
          <Text style={styles.score}>
            {result.score.me} : {result.score.opponent}
          </Text>
          <Text style={[styles.name, styles.right]} numberOfLines={1}>
            {info.opponent.nickname}
          </Text>
        </View>
        {wagerLine && <Text style={styles.wager}>{wagerLine}</Text>}
        <Text style={styles.meta}>
          명중률 {myAccuracy === null ? '-' : `${myAccuracy}%`} ({result.stats.me.hits}/{result.stats.me.shots})
        </Text>
        <Text style={styles.meta} accessibilityLabel={record ? `둘의 전적 ${record.wins}승 ${record.losses}패 ${record.draws}무` : '둘의 전적 불러오는 중'}>
          둘의 전적{' '}
          {record
            ? `${record.wins}승 ${record.losses}패${record.draws ? ` ${record.draws}무` : ''}`
            : recordFailed
              ? '불러오지 못했어요'
              : '…'}
        </Text>
      </View>

      {closed && <Text style={styles.notice}>방장이 나가서 방이 닫혔어요. 복수전은 새 방에서 해 주세요.</Text>}
      {opponentLeft && <Text style={styles.notice}>상대가 방에서 나갔어요. 복수전을 누르면 새 상대를 기다려요.</Text>}
      {!opponentLeft && opponentWantsRematch && <Text style={styles.notice}>상대가 복수전을 원해요!</Text>}

      <Pressable
        accessibilityRole="button"
        disabled={busy || closed}
        onPress={() => void rematch()}
        style={({ pressed }) => [common.button, styles.wide, (busy || closed) && common.buttonDisabled, pressed && common.buttonPressed]}
      >
        <Text style={common.buttonLabel}>복수전</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={share} style={({ pressed }) => [common.buttonSecondary, styles.wide, pressed && common.buttonPressed]}>
        <Text style={common.buttonSecondaryLabel}>결과 공유</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={exit} style={({ pressed }) => [common.buttonSecondary, styles.wide, pressed && common.buttonPressed]}>
        <Text style={common.buttonSecondaryLabel}>나가기</Text>
      </Pressable>
      {error && <Text style={styles.error}>{error}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { gap: 14, alignItems: 'stretch' },
  title: { color: colors.text, fontSize: 40, fontWeight: '900', textAlign: 'center' },
  win: { color: colors.accent },
  lose: { color: colors.danger },
  reason: { color: colors.subtext, fontSize: 14, textAlign: 'center' },
  card: { padding: 16, borderRadius: 8, backgroundColor: colors.panel, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' },
  right: { textAlign: 'right' },
  score: { color: colors.text, fontSize: 28, fontWeight: '900' },
  wager: { color: colors.accent, fontSize: 15, fontWeight: '700' },
  meta: { color: colors.muted, fontSize: 14 },
  notice: { color: colors.text, fontSize: 14, padding: 12, borderRadius: 8, backgroundColor: colors.panelHighlight },
  wide: { alignSelf: 'stretch', alignItems: 'center' },
  error: { color: colors.danger, fontSize: 14 },
});
