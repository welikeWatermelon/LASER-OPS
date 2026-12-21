import { randomUUID } from 'expo-crypto';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useGameConfig } from '@/features/config/GameConfigProvider';
import { useSession } from '@/features/session/SessionProvider';
import { colors, common } from '@/features/ui/theme';
import { stageEnemyNames } from '@/game/gameConfig';
import { enemyCount } from '@/game/storyStages';
import { API_BASE_URL, isLocalServer } from '@/net/apiBaseUrl';
import type { StoryBoard, StoryResultAnswer, StoryStageView } from '@/net/storyClient';

import { simulateClear } from './simulateRun';
import { storyApi, storyQueue } from './storyServices';

const STATUS_LABEL = { LOCKED: '잠김', OPEN: '도전 가능', CLEARED: '클리어' } as const;

type Load = { kind: 'loading' } | { kind: 'ok'; board: StoryBoard } | { kind: 'error'; message: string };

/**
 * 화면 4 스토리 스테이지 선택. 챕터별 스테이지, 잠김·열림·클리어, 별, 최고 기록.
 * 들어올 때마다 폰에 쌓인 결과를 먼저 보내고(story.md 큐 규칙) 서버 진행도로 그린다.
 * 출격하면 카메라 전투 화면(/battle)으로 간다. 돌아오면 진행도를 다시 읽는다.
 */
export function StoryScreen() {
  const insets = useSafeAreaInsets();
  const { config, reload: reloadConfig } = useGameConfig();
  /** 서버 설정이 더 새로우면 한 번 다시 받는다 (버전마다 한 번) */
  const triedConfigVersion = useRef<number | null>(null);
  const [configReloading, setConfigReloading] = useState(false);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [selected, setSelected] = useState<string | null>(null);
  const [lastAnswer, setLastAnswer] = useState<StoryResultAnswer | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const requestId = useRef(0);
  const { state: session } = useSession();
  const userId = session?.status === 'signed-in' ? session.user.id : null;

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    if (!storyApi) {
      setLoad({ kind: 'error', message: '서버 주소가 없어요 (.env의 EXPO_PUBLIC_API_BASE_URL)' });
      return;
    }
    if (userId) {
      const report = await storyQueue.flush(userId);
      if (id === requestId.current) setNotice(report.remaining > 0 ? `보내지 못한 기록 ${report.remaining}개가 있어요. 연결되면 다시 보낼게요` : null);
    }
    const r = await storyApi.board();
    if (id !== requestId.current) return;
    if (r.kind === 'ok') setLoad({ kind: 'ok', board: r.value });
    else setLoad({ kind: 'error', message: r.kind === 'rejected' ? `서버가 거절했어요 (${r.code ?? r.status})` : `서버에 연결하지 못했어요 (${r.reason})` });
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const board = load.kind === 'ok' ? load.board : null;
  const stageDef = selected ? config.stages.find((s) => s.code === selected) : undefined;
  const stageView = board?.chapters.flatMap((c) => c.stages).find((s) => s.code === selected);
  // 앱 설정과 서버 설정 버전이 다르면 웨이브 구성이 다를 수 있다
  const configMismatch = board !== null && board.configVersion !== config.version;
  const serverConfigVersion = board?.configVersion ?? null;
  // effect가 돌기 전 첫 프레임에도 "받는 중"으로 보이게 렌더 중에 계산한다
  const reloadPending = serverConfigVersion !== null && serverConfigVersion > config.version && triedConfigVersion.current !== serverConfigVersion;
  useEffect(() => {
    if (serverConfigVersion === null || serverConfigVersion <= config.version) return;
    if (triedConfigVersion.current === serverConfigVersion) return;
    triedConfigVersion.current = serverConfigVersion;
    setConfigReloading(true);
    void reloadConfig().finally(() => setConfigReloading(false));
  }, [serverConfigVersion, config.version, reloadConfig]);

  const simulate = async () => {
    if (!stageDef || !userId || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const run = simulateClear(stageDef, config, Date.now());
      const result = run.result(randomUUID());
      if (!result) {
        setNotice('너무 긴 판이라 기록을 낼 수 없어요');
        return;
      }
      await storyQueue.add(userId, result);
      // 이미 돌던 전송이 이 결과를 넣기 전에 끝났을 수 있어, 못 찾으면 한 번 더 보낸다
      let report = await storyQueue.flush(userId);
      const find = () => ({
        answer: report.answered.find((a) => a.resultId === result.resultId) ?? null,
        dropped: report.dropped.find((d) => d.result.resultId === result.resultId) ?? null,
      });
      if (!find().answer && !find().dropped && report.stoppedBy === null) report = await storyQueue.flush(userId);
      const { answer, dropped } = find();
      setLastAnswer(answer);
      if (answer) {
        AccessibilityInfo.announceForAccessibility(
          answer.accepted ? `${answer.stageCode} 별 ${answer.stars}개${answer.unlocked.length ? `, ${answer.unlocked.join(', ')} 열림` : ''}` : '기록이 반영되지 않았어요',
        );
      } else {
        setNotice(dropped ? `서버가 받지 않았어요 (${dropped.code ?? '모양 오류'})` : '아직 보내지 못했어요. 연결되면 다시 보낼게요');
      }
      void refresh();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 32, paddingLeft: insets.left + 20, paddingRight: insets.right + 20 }]}
    >
      <View style={styles.header}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.link}>뒤로</Text>
        </Pressable>
        <Text style={common.heading}>스토리</Text>
        <View style={styles.headerSlot} />
      </View>

      {load.kind === 'loading' && <ActivityIndicator color={colors.accent} accessibilityLabel="스토리 진행도를 불러오는 중" />}
      {load.kind === 'error' && (
        <View style={styles.panel}>
          <Text style={styles.error}>{load.message}</Text>
          <Pressable accessibilityRole="button" onPress={() => void refresh()} style={({ pressed }) => [common.buttonSecondary, pressed && common.buttonPressed]}>
            <Text style={common.buttonSecondaryLabel}>다시 시도</Text>
          </Pressable>
        </View>
      )}

      {board && (
        <View
          style={styles.progress}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="스토리 진행률"
          accessibilityValue={{ min: 0, max: board.total, now: board.cleared, text: `${board.total}개 중 ${board.cleared}개 클리어` }}
        >
          <Text style={styles.progressText}>
            {board.cleared} / {board.total} 클리어
          </Text>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${board.total ? (board.cleared / board.total) * 100 : 0}%` }]} />
          </View>
          {configMismatch && (
            <Text style={styles.hint}>
              {configReloading || reloadPending
                ? `서버의 새 게임 설정(v${board.configVersion})을 받는 중이에요`
                : `폰의 게임 설정(v${config.version})이 서버(v${board.configVersion})와 달라요. 연결을 확인하고 다시 열어 주세요`}
            </Text>
          )}
        </View>
      )}

      {board?.chapters.map((chapter) => (
        <View key={chapter.chapter} style={styles.chapter}>
          <Text style={styles.chapterTitle}>챕터 {chapter.chapter}</Text>
          {chapter.stages.map((stage) => (
            <StageCard
              key={stage.code}
              stage={stage}
              current={board.current === stage.code}
              selected={selected === stage.code}
              onPress={() => setSelected(selected === stage.code ? null : stage.code)}
            />
          ))}
        </View>
      ))}

      {stageView && stageView.status !== 'LOCKED' && (
        <View style={styles.panel}>
          <Text style={styles.panelTitle}>
            {stageView.code} {stageView.name}
          </Text>
          <Text style={styles.meta}>
            웨이브 {stageView.waveCount}개 · 적 {stageView.enemyCount}마리
            {stageDef ? ` · 별: 클리어, HP ${Math.round(stageDef.stars.minHpRatio * 100)}% 이상, 명중률 ${Math.round(stageDef.stars.minAccuracy * 100)}% 이상` : ''}
          </Text>
          {stageDef && <Text style={styles.meta}>{`출현: ${stageEnemyNames(stageDef, config)}`}</Text>}
          {stageDef?.briefing ? <Text style={styles.briefing}>{stageDef.briefing}</Text> : null}
          {stageDef && !configMismatch && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${stageView.code} 출격`}
              onPress={() => router.push({ pathname: '/battle', params: { mode: 'story', stage: stageDef.code } })}
              style={({ pressed }) => [common.button, pressed && common.buttonPressed]}
            >
              <Text style={common.buttonLabel}>출격 ▶</Text>
            </Pressable>
          )}
          {!stageDef && !configReloading && !reloadPending && <Text style={styles.hint}>폰의 게임 설정에 이 스테이지가 없어요. 연결을 확인하고 다시 열어 주세요</Text>}
          {__DEV__ && isLocalServer(API_BASE_URL) && stageDef && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: busy || !userId }}
              disabled={busy || !userId}
              onPress={() => void simulate()}
              style={({ pressed }) => [common.buttonSecondary, (busy || !userId) && common.buttonDisabled, pressed && common.buttonPressed]}
            >
              <Text style={common.buttonSecondaryLabel}>개발용 가짜 클리어 ({enemyCount(stageDef)}마리)</Text>
            </Pressable>
          )}
        </View>
      )}

      {lastAnswer && (
        <View style={styles.panel}>
          <Text style={styles.panelTitle}>{lastAnswer.stageCode} 결과</Text>
          {lastAnswer.accepted ? (
            <>
              <Text style={styles.stars} accessibilityLabel={`별 ${lastAnswer.stars}개`}>
                {starText(lastAnswer.stars)}
              </Text>
              <Text style={styles.meta}>
                최고 {lastAnswer.bestStars}개{lastAnswer.unlocked.length ? ` · ${lastAnswer.unlocked.join(', ')} 열림!` : ''}
              </Text>
            </>
          ) : (
            <Text style={styles.error}>기록이 반영되지 않았어요</Text>
          )}
        </View>
      )}
      {notice && <Text style={styles.hint}>{notice}</Text>}
    </ScrollView>
  );
}

function StageCard({ stage, current, selected, onPress }: { stage: StoryStageView; current: boolean; selected: boolean; onPress: () => void }) {
  const locked = stage.status === 'LOCKED';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: locked, selected }}
      accessibilityLabel={`${stage.code} ${stage.name}, ${STATUS_LABEL[stage.status]}, 별 ${stage.stars}개`}
      disabled={locked}
      onPress={onPress}
      style={[styles.card, current && styles.cardCurrent, selected && styles.cardSelected, locked && styles.cardLocked]}
    >
      <Text style={styles.cardCode}>{stage.code}</Text>
      <View style={styles.cardBody}>
        <Text style={styles.cardName}>{stage.name}</Text>
        <Text style={styles.meta}>
          {STATUS_LABEL[stage.status]}
          {stage.bestTimeMs !== null ? ` · 최고 ${(stage.bestTimeMs / 1000).toFixed(1)}초` : ''}
        </Text>
      </View>
      <Text style={styles.cardStars} accessibilityElementsHidden importantForAccessibility="no">
        {locked ? '🔒' : starText(stage.stars)}
      </Text>
    </Pressable>
  );
}

const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { gap: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerSlot: { width: 32 },
  link: { color: colors.subtext, fontSize: 15 },
  progress: { gap: 6 },
  progressText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.panel, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.accent },
  chapter: { gap: 8 },
  chapterTitle: { color: colors.muted, fontSize: 14, fontWeight: '700' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 8, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line },
  /** 지금 도전할 스테이지: 왼쪽 굵은 형광 줄 */
  cardCurrent: { borderLeftWidth: 4, borderLeftColor: colors.accent },
  cardSelected: common.selected,
  cardLocked: { opacity: 0.45 },
  cardCode: { color: colors.accent, fontSize: 16, fontWeight: '800', width: 36 },
  cardBody: { flex: 1, gap: 2 },
  cardName: { color: colors.text, fontSize: 15, fontWeight: '700' },
  cardStars: { color: colors.star, fontSize: 16 },
  panel: { padding: 16, borderRadius: 8, backgroundColor: colors.panel, gap: 10 },
  panelTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  meta: { color: colors.subtext, fontSize: 13 },
  briefing: { color: colors.text, fontSize: 14, lineHeight: 20, fontStyle: 'italic' },
  stars: { color: colors.star, fontSize: 28 },
  hint: { color: colors.subtext, fontSize: 13 },
  error: { color: colors.danger, fontSize: 14 },
});
