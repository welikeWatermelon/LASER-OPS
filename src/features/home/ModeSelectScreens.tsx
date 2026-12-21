import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, common, fonts } from '@/features/ui/theme';

import { ModeCard } from './HomeScreen';

function ModeSelect({ code, title, children }: { code: string; title: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24, paddingLeft: insets.left + 24, paddingRight: insets.right + 24 }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.back}>‹ 뒤로</Text>
        </Pressable>
        <View>
          <Text style={styles.code}>{code}</Text>
          <Text style={[common.heading, styles.title]} accessibilityRole="header">
            {title}
          </Text>
        </View>
        <View style={styles.slot} />
      </View>
      <View style={styles.cards}>{children}</View>
    </ScrollView>
  );
}

/** 싱글: 스토리 / 랭킹 */
export function SingleModeScreen() {
  return (
    <ModeSelect code="SINGLE // MODE SELECT" title="싱글">
      <ModeCard code="STORY" title="스토리" lines={['스테이지를 깨며 다음이 열려요', '별 3개에 도전']} onPress={() => router.push('/story')} />
      <ModeCard code="RANKING" title="랭킹" lines={['60초 안에 최대한 많이 잡기', '콤보로 점수 올려 전체·주간 순위 경쟁']} onPress={() => router.push('/ranking')} />
    </ModeSelect>
  );
}

/** 멀티: 1:1 / 팀전 (팀전은 3단계) */
export function MultiModeScreen() {
  return (
    <ModeSelect code="MULTI // MODE SELECT" title="멀티">
      <ModeCard code="DUEL" title="1:1 대결" lines={['방 코드로 둘이 한 판', '내기 걸고 3판 2선승']} onPress={() => router.push('/duel')} />
      <ModeCard code="TEAM" title="팀전" lines={['최대 30명, 2~4팀', '시간제 점수전']} badge="준비 중 · 1:1 출시 뒤 열려요" disabled onPress={() => undefined} />
    </ModeSelect>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, gap: 24 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  back: { color: colors.subtext, fontSize: 15 },
  code: { color: colors.subtext, fontSize: 11, fontFamily: fonts.mono, letterSpacing: 2, textAlign: 'center' },
  title: { textAlign: 'center' },
  slot: { width: 48 },
  cards: { flexGrow: 1, flexDirection: 'row', gap: 16 },
});
