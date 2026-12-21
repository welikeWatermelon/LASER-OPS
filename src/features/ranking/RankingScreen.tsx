import { randomUUID } from 'expo-crypto';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useGameConfig } from '@/features/config/GameConfigProvider';
import { useSession } from '@/features/session/SessionProvider';
import { colors, common } from '@/features/ui/theme';
import { API_BASE_URL, isLocalServer } from '@/net/apiBaseUrl';
import type { MyRanking, RankingBoard, RankingPeriod } from '@/net/rankingClient';

import { rankingApi, rankingQueue } from './rankingServices';
import { simulateRanking } from './simulateRanking';

type Loaded = { board: RankingBoard; mine: MyRanking };
type ViewState = { status: 'loading' } | { status: 'loaded'; data: Loaded } | { status: 'failed'; reason: string };

/** 개발 모드 + 내 PC·사설망 서버일 때만 가짜 기록 버튼 (운영 랭킹에 가짜 기록이 오르지 않게) */
const SHOW_DEV_TOOLS = __DEV__ && isLocalServer(API_BASE_URL);

const TABS: { period: RankingPeriod; label: string }[] = [
  { period: 'all', label: '전체' },
  { period: 'weekly', label: '주간' },
];

/** 화면 11 랭킹: 전체/주간 탭, 상위 50명, 내 순위, 새로고침 (docs/screens.md) */
export function RankingScreen() {
  const insets = useSafeAreaInsets();
  const { config } = useGameConfig();
  const [period, setPeriod] = useState<RankingPeriod>('all');
  const [view, setView] = useState<ViewState>({ status: 'loading' });
  /** 마지막으로 보낸 요청 번호. 탭을 빠르게 바꾸거나 새로고침을 여러 번 눌러도 마지막 요청 결과만 쓴다 */
  const latestRequest = useRef(0);
  const { state: session } = useSession();
  const userId = session?.status === 'signed-in' ? session.user.id : null;
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
  const simulatingRef = useRef(false);

  /** 랭킹을 다시 읽는다. 쌓인 기록을 먼저 보내고, 못 보내고 남은 수를 돌려준다 */
  const load = useCallback(async (target: RankingPeriod): Promise<number> => {
    const requestId = ++latestRequest.current;
    const settle = (next: ViewState) => {
      if (requestId === latestRequest.current) setView(next);
    };
    if (!rankingApi) {
      settle({ status: 'failed', reason: '서버 주소가 없어요 (.env의 EXPO_PUBLIC_API_BASE_URL)' });
      return 0;
    }
    settle({ status: 'loading' });
    // 쌓여 있던 기록을 먼저 보내야 내 순위가 맞다
    let remaining = 0;
    if (userId) {
      remaining = (await rankingQueue.flush(userId)).remaining;
      if (requestId === latestRequest.current) {
        const notice = remaining > 0 ? `보내지 못한 기록 ${remaining}개가 있어요. 연결되면 다시 보낼게요` : null;
        setPendingNotice(notice);
        if (notice) AccessibilityInfo.announceForAccessibility(notice);
      }
    }
    const [board, mine] = await Promise.all([rankingApi.top(target), rankingApi.mine(target)]);
    if (board.kind !== 'ok') settle({ status: 'failed', reason: describeFailure(board) });
    else if (mine.kind !== 'ok') settle({ status: 'failed', reason: describeFailure(mine) });
    else settle({ status: 'loaded', data: { board: board.value, mine: mine.value } });
    return remaining;
  }, [userId]);

  /** 개발 모드 전용: 가짜 타임어택 한 판을 큐로 보내고 랭킹을 다시 읽는다 */
  const simulate = async () => {
    if (!userId || simulatingRef.current) return;
    simulatingRef.current = true;
    setSimulating(true);
    try {
      const run = simulateRanking(config, Date.now()).result(randomUUID());
      if (!run) return;
      await rankingQueue.add(userId, run);
      const remaining = await load(period);
      AccessibilityInfo.announceForAccessibility(remaining > 0 ? '큐에 넣었지만 아직 못 보냈어요' : '가짜 기록을 보냈어요');
    } finally {
      simulatingRef.current = false;
      setSimulating(false);
    }
  };

  // 전투에서 돌아오면 방금 낸 기록이 보이게 화면에 들어올 때마다 다시 읽는다
  useFocusEffect(
    useCallback(() => {
      void load(period);
    }, [load, period]),
  );

  // 화면을 떠나면 늦게 온 응답은 버린다
  useEffect(
    () => () => {
      latestRequest.current += 1;
    },
    [],
  );

  const weaponName = (code: string | null) => (code ? (config.weapons.find((w) => w.code === code)?.name ?? code) : '-');

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 16, paddingLeft: insets.left + 16, paddingRight: insets.right + 16 }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.back}>‹ 뒤로</Text>
        </Pressable>
        <Text style={common.heading}>랭킹</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: view.status === 'loading' }}
          disabled={view.status === 'loading'}
          onPress={() => void load(period)}
          hitSlop={12}
        >
          <Text style={styles.back}>새로고침</Text>
        </Pressable>
      </View>

      <View style={styles.tabs} accessibilityRole="tablist">
        {TABS.map((tab) => (
          <Pressable
            key={tab.period}
            accessibilityRole="tab"
            accessibilityState={{ selected: period === tab.period }}
            onPress={() => setPeriod(tab.period)}
            style={[styles.tab, period === tab.period && styles.tabSelected]}
          >
            <Text style={[styles.tabLabel, period === tab.period && styles.tabLabelSelected]}>{tab.label}</Text>
          </Pressable>
        ))}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="랭킹 모드 출격"
        onPress={() => router.push({ pathname: '/battle', params: { mode: 'ranking' } })}
        style={({ pressed }) => [common.button, styles.start, pressed && common.buttonPressed]}
      >
        <Text style={common.buttonLabel}>출격 ▶ 60초 타임어택</Text>
      </Pressable>

      {pendingNotice && <Text style={styles.reason}>{pendingNotice}</Text>}
      {SHOW_DEV_TOOLS && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: simulating || !userId }}
          disabled={simulating || !userId}
          onPress={() => void simulate()}
          style={({ pressed }) => [common.buttonSecondary, (simulating || !userId) && common.buttonDisabled, pressed && common.buttonPressed]}
        >
          <Text style={common.buttonSecondaryLabel}>개발용 가짜 기록 (웨이브 5)</Text>
        </Pressable>
      )}

      {view.status === 'loading' && <ActivityIndicator accessibilityLabel="불러오는 중" color={colors.accent} style={styles.center} />}

      {view.status === 'failed' && (
        <View style={styles.center}>
          <Text style={common.body}>랭킹을 불러오지 못했어요.</Text>
          <Text style={styles.reason}>{view.reason}</Text>
          <Pressable accessibilityRole="button" onPress={() => void load(period)} style={[common.button, styles.retry]}>
            <Text style={common.buttonLabel}>다시 시도</Text>
          </Pressable>
        </View>
      )}

      {view.status === 'loaded' && (
        <>
          <View style={styles.mine}>
            <Text style={styles.mineLabel}>
              내 순위{view.data.board.periodStart && view.data.board.periodEnd ? ` · ${weekLabel(view.data.board.periodStart, view.data.board.periodEnd)}` : ''}
            </Text>
            <Text style={styles.mineValue}>
              {view.data.mine.rank === null
                ? '아직 기록이 없어요'
                : `${view.data.mine.rank}위 / ${view.data.mine.totalPlayers}명 · ${(view.data.mine.score ?? 0).toLocaleString()}점 · ${weaponName(view.data.mine.weaponCode)}`}
            </Text>
          </View>

          <FlatList
            data={view.data.board.entries}
            keyExtractor={(item) => String(item.rank)}
            contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
            ListEmptyComponent={<Text style={[common.body, styles.empty]}>아직 이 기간의 기록이 없어요.</Text>}
            renderItem={({ item }) => (
              <View style={[styles.row, item.isMe && styles.rowMe]}>
                <Text style={styles.rank}>{item.rank}</Text>
                <View style={styles.who}>
                  <Text style={styles.nickname} numberOfLines={1}>
                    {item.nickname}
                    {item.isMe ? ' (나)' : ''}
                  </Text>
                  <Text style={styles.weapon}>{weaponName(item.weaponCode)}</Text>
                </View>
                <Text style={styles.wave}>{item.score.toLocaleString()}점</Text>
              </View>
            )}
          />
        </>
      )}
    </View>
  );
}

/** 주간 기간 표시 (한국 시간): 12/21(월) ~ 12/27(일) */
function weekLabel(startIso: string, endIso: string) {
  const fmt = (ms: number) => {
    const kst = new Date(ms + 9 * 60 * 60 * 1000);
    return `${kst.getUTCMonth() + 1}/${kst.getUTCDate()}`;
  };
  return `${fmt(Date.parse(startIso))}(월) ~ ${fmt(Date.parse(endIso) - 1)}(일)`;
}

function describeFailure(result: { kind: 'rejected'; status: number; code: string | null } | { kind: 'unreachable'; reason: string }) {
  return result.kind === 'unreachable' ? result.reason : `서버가 거절했어요 (${result.status} ${result.code ?? ''})`;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { color: colors.subtext, fontSize: 15 },
  tabs: { flexDirection: 'row', gap: 8 },
  start: { alignSelf: 'stretch', alignItems: 'center', marginBottom: 8 },
  tab: { ...common.outlined, flex: 1, paddingVertical: 10, borderRadius: 8, backgroundColor: colors.panel, alignItems: 'center' },
  tabSelected: common.selected,
  tabLabel: { color: colors.subtext, fontSize: 15, fontWeight: '600' },
  tabLabelSelected: { color: colors.accent },
  center: { marginTop: 48, alignItems: 'center', gap: 8 },
  reason: { color: colors.subtext, fontSize: 12, textAlign: 'center' },
  retry: { alignSelf: 'center', marginTop: 8 },
  mine: { padding: 14, borderRadius: 8, backgroundColor: colors.panelHighlight, gap: 4 },
  mineLabel: { color: colors.subtext, fontSize: 12 },
  mineValue: { color: colors.text, fontSize: 15, fontWeight: '600' },
  empty: { textAlign: 'center', marginTop: 32 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.panelHighlight },
  rowMe: { backgroundColor: colors.panel, borderRadius: 8 },
  rank: { width: 32, color: colors.accent, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  who: { flex: 1 },
  nickname: { color: colors.text, fontSize: 15, fontWeight: '600' },
  weapon: { color: colors.subtext, fontSize: 12 },
  wave: { color: colors.text, fontSize: 15, fontWeight: '700' },
});
