import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Brackets, LogLine } from '@/features/ui/Hud';
import { colors, common, fonts } from '@/features/ui/theme';
import type { StageDef } from '@/game/storyStages';
import type { RankingRunAnswer } from '@/net/rankingClient';
import type { StoryResultAnswer } from '@/net/storyClient';

import type { SubmitOutcome } from './submitResult';

export type BattleSummary =
  | {
      kind: 'story';
      stage: StageDef;
      cleared: boolean;
      /** 서버 답이 오기 전에 보여줄 폰 계산 별 */
      localStars: number;
      hpLeft: number;
      shots: number;
      hits: number;
      kills: number;
      playMs: number;
      nextStage: string | null;
      submit: Promise<SubmitOutcome<StoryResultAnswer> | null>;
    }
  | {
      kind: 'ranking';
      score: number;
      kills: number;
      shots: number;
      hits: number;
      bestCombo: number;
      /** 중간에 그만둔 판 (기록을 내지 않는다) */
      abandoned: boolean;
      submit: Promise<SubmitOutcome<RankingRunAnswer> | null>;
    };

type Sent<A> = { kind: 'sending' } | { kind: 'done'; outcome: SubmitOutcome<A> | null };

/** 화면 10 결과. 별·점수는 서버가 확정한 값을 우선 보여주고, 오기 전엔 폰 계산값을 "예상"으로 보여준다 */
export function BattleResult({
  summary,
  signedIn,
  onRetry,
  onNext,
}: {
  summary: BattleSummary;
  signedIn: boolean;
  onRetry: () => void;
  onNext: (stageCode: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [sent, setSent] = useState<Sent<StoryResultAnswer | RankingRunAnswer>>({ kind: 'sending' });

  useEffect(() => {
    let alive = true;
    (summary.submit as Promise<SubmitOutcome<StoryResultAnswer | RankingRunAnswer> | null>)
      .then((outcome) => alive && setSent({ kind: 'done', outcome }))
      .catch(() => alive && setSent({ kind: 'done', outcome: { kind: 'pending', reason: null } }));
    return () => {
      alive = false;
    };
  }, [summary.submit]);

  const time = summary.kind === 'story' ? formatMs(summary.playMs) : '';
  const outcome = sent.kind === 'done' ? sent.outcome : null;

  let title: string;
  let titleColor: string;
  let stars: number | null = null;
  let starsConfirmed = false;
  let unlocked: string[] = [];
  let rejected = false;
  if (summary.kind === 'story') {
    title = summary.cleared ? 'MISSION CLEAR' : 'MISSION FAILED';
    titleColor = summary.cleared ? colors.accent : colors.danger;
    const answer = outcome?.kind === 'answered' ? (outcome.answer as StoryResultAnswer) : null;
    // 서버가 인정하지 않은 판은 별을 보여주지 않는다
    stars = answer && !answer.accepted ? null : answer ? answer.stars : summary.localStars;
    starsConfirmed = !!answer?.accepted;
    rejected = !!answer && !answer.accepted;
    unlocked = answer?.accepted ? answer.unlocked : [];
  } else {
    title = summary.abandoned ? 'ABORTED' : 'TIME UP';
    titleColor = summary.abandoned ? colors.subtext : colors.accent;
  }

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(
      summary.kind === 'story'
        ? `${summary.cleared ? '클리어' : '실패'}. ${stars !== null ? `별 ${stars}개` : ''}`
        : summary.abandoned
          ? '그만뒀어요. 이번 판은 기록되지 않아요'
          : `${summary.score}점, ${summary.kills}마리 처치`,
    );
    // 처음 한 번만 알린다
  }, []);

  return (
    <ScrollView
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 24, paddingLeft: insets.left + 32, paddingRight: insets.right + 32 },
      ]}
    >
      <View style={styles.columns}>
        <View style={styles.left}>
          <Text style={styles.code}>{summary.kind === 'story' ? `STORY // ${summary.stage.code} ${summary.stage.name}` : 'RANKING // 60s TIME ATTACK'}</Text>
          <Text style={[styles.title, { color: titleColor }]} accessibilityRole="header">
            {title}
          </Text>
          {stars !== null && (
            <Text style={styles.stars} accessibilityLabel={`별 ${stars}개${starsConfirmed ? '' : ', 예상'}`}>
              {'★'.repeat(stars) + '☆'.repeat(3 - stars)}
              {!starsConfirmed && <Text style={styles.estimate}> 예상</Text>}
            </Text>
          )}
          {unlocked.length > 0 && <Text style={styles.unlocked}>{`${unlocked.join(', ')} 열림!`}</Text>}

          <View style={styles.stats}>
            <Brackets size={10} />
            {summary.kind === 'story' ? (
              <>
                <Stat label="남은 HP" value={`${summary.hpLeft}`} />
                <Stat label="명중률" value={summary.shots > 0 ? `${Math.round((summary.hits / summary.shots) * 100)}%` : '-'} />
                <Stat label="처치" value={`${summary.kills}`} />
                <Stat label="시간" value={time} />
              </>
            ) : (
              <>
                <Stat label="점수" value={summary.score.toLocaleString()} />
                <Stat label="처치" value={`${summary.kills}`} />
                <Stat label="최고 콤보" value={summary.bestCombo >= 2 ? `x${summary.bestCombo}` : '-'} />
                <Stat label="명중률" value={summary.shots > 0 ? `${Math.round((summary.hits / summary.shots) * 100)}%` : '-'} />
              </>
            )}
          </View>
          {summary.kind === 'ranking' && summary.abandoned ? (
            <LogLine tone="warn">SYNC 그만둔 판은 랭킹에 기록하지 않아요</LogLine>
          ) : (
            <SendLine signedIn={signedIn} sent={sent} />
          )}
        </View>

        <View style={styles.actions}>
          {summary.kind === 'story' && summary.cleared && !rejected && summary.nextStage && (
            <Pressable
              accessibilityRole="button"
              onPress={() => onNext(summary.nextStage!)}
              style={({ pressed }) => [common.button, styles.wide, pressed && common.buttonPressed]}
            >
              <Text style={common.buttonLabel}>{`다음 스테이지 ${summary.nextStage}`}</Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={onRetry}
            style={({ pressed }) => [
              summary.kind === 'story' && summary.cleared && !rejected && summary.nextStage ? common.buttonSecondary : common.button,
              styles.wide,
              pressed && common.buttonPressed,
            ]}
          >
            <Text style={[common.buttonLabel, summary.kind === 'story' && summary.cleared && !rejected && summary.nextStage && common.buttonSecondaryLabel]}>
              다시 하기
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => (router.canGoBack() ? router.back() : router.replace(summary.kind === 'story' ? '/story' : '/ranking'))}
            style={({ pressed }) => [common.buttonSecondary, styles.wide, pressed && common.buttonPressed]}
          >
            <Text style={[common.buttonLabel, common.buttonSecondaryLabel]}>{summary.kind === 'story' ? '스테이지 목록' : '랭킹 보기'}</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

function SendLine({ signedIn, sent }: { signedIn: boolean; sent: Sent<unknown> }) {
  if (!signedIn) return <LogLine tone="warn">SYNC 서버에 연결되지 않은 채 시작해서 이번 기록은 저장하지 못했어요</LogLine>;
  if (sent.kind === 'sending') return <LogLine>SYNC 기록 보내는 중…</LogLine>;
  const outcome = sent.outcome;
  if (outcome === null) return <LogLine tone="warn">SYNC 너무 긴 판이라 기록을 낼 수 없어요</LogLine>;
  if (outcome.kind === 'answered') {
    const notAccepted = 'accepted' in (outcome.answer as object) && !(outcome.answer as StoryResultAnswer).accepted;
    return notAccepted ? <LogLine tone="danger">SYNC 서버 검증에서 인정되지 않았어요</LogLine> : <LogLine>SYNC 서버에 저장했어요</LogLine>;
  }
  if (outcome.kind === 'dropped') return <LogLine tone="danger">{`SYNC   서버가 받지 않았어요 (${outcome.code ?? '모양 오류'})`}</LogLine>;
  return <LogLine tone="warn">SYNC 아직 못 보냈어요. 연결되면 다시 보낼게요</LogLine>;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${label} ${value}`}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

const formatMs = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: 'center' },
  columns: { flexDirection: 'row', gap: 32, alignItems: 'center', flexWrap: 'wrap' },
  left: { flex: 1, minWidth: 300, gap: 10 },
  code: { color: colors.subtext, fontFamily: fonts.mono, fontSize: 12, letterSpacing: 2 },
  title: { fontFamily: fonts.mono, fontSize: 36, fontWeight: '900', letterSpacing: 4 },
  stars: { color: colors.star, fontSize: 32 },
  estimate: { color: colors.subtext, fontSize: 13 },
  unlocked: { color: colors.accent, fontSize: 15, fontWeight: '800' },
  stats: { flexDirection: 'row', padding: 14, gap: 24, flexWrap: 'wrap' },
  stat: { gap: 2 },
  statLabel: { color: colors.subtext, fontSize: 12 },
  statValue: { color: colors.text, fontFamily: fonts.mono, fontSize: 22, fontWeight: '800' },
  actions: { width: 240, gap: 12 },
  wide: { alignSelf: 'stretch', alignItems: 'center' },
});
