import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { authorizedRequest } from '@/features/api';
import { useGameConfig } from '@/features/config/GameConfigProvider';
import { colors, common } from '@/features/ui/theme';
import { createRankingApi, type MyRanking, type RankingBoard, type RankingPeriod } from '@/net/rankingClient';

const rankingApi = authorizedRequest ? createRankingApi(authorizedRequest) : null;

type Loaded = { board: RankingBoard; mine: MyRanking };
type ViewState = { status: 'loading' } | { status: 'loaded'; data: Loaded } | { status: 'failed'; reason: string };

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

  const load = useCallback(async (target: RankingPeriod) => {
    const requestId = ++latestRequest.current;
    const settle = (next: ViewState) => {
      if (requestId === latestRequest.current) setView(next);
    };
    if (!rankingApi) {
      settle({ status: 'failed', reason: '서버 주소가 없어요 (.env의 EXPO_PUBLIC_API_BASE_URL)' });
      return;
    }
    settle({ status: 'loading' });
    const [board, mine] = await Promise.all([rankingApi.top(target), rankingApi.mine(target)]);
    if (board.kind !== 'ok') return settle({ status: 'failed', reason: describeFailure(board) });
    if (mine.kind !== 'ok') return settle({ status: 'failed', reason: describeFailure(mine) });
    settle({ status: 'loaded', data: { board: board.value, mine: mine.value } });
  }, []);

  useEffect(() => {
    void load(period);
  }, [load, period]);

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
                : `${view.data.mine.rank}위 / ${view.data.mine.totalPlayers}명 · 웨이브 ${view.data.mine.bestWave} · ${weaponName(view.data.mine.weaponCode)}`}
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
                <Text style={styles.wave}>웨이브 {item.bestWave}</Text>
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
  tab: { flex: 1, paddingVertical: 10, borderRadius: 8, backgroundColor: colors.panel, alignItems: 'center' },
  tabSelected: { backgroundColor: colors.accent },
  tabLabel: { color: colors.subtext, fontSize: 15, fontWeight: '600' },
  tabLabelSelected: { color: '#fff' },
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
