import { Pressable, StyleSheet, Text, View } from 'react-native';

import { HUD_THEMES, type HudThemeId, useHudTheme } from '@/features/ui/hudTheme';
import { colors, fonts } from '@/features/ui/theme';

/** 고를 수 있는 전투 화면 테마와 한 줄 설명 (dev/orders/002: 야간 투시경은 모드·스킨으로) */
const OPTIONS: { id: HudThemeId; description: string }[] = [
  { id: 'v2', description: '흰 글자와 그림자. 밝은 곳·어두운 곳 모두 무난해요' },
  { id: 'nightOps', description: '초록 야간 투시경 톤. 카메라 화면에 초록 막을 씌워요' },
];

/**
 * 설정 화면의 "전투 화면" 칸. 고른 값은 폰에 저장되고(HudThemeProvider), 다음 전투부터 바로 적용된다.
 * 계정과 상관없는 폰 설정이라 서버에 보내지 않는다.
 */
export function HudThemePicker() {
  const { theme, setTheme } = useHudTheme();
  return (
    <View style={styles.panel} accessibilityRole="radiogroup" accessibilityLabel="전투 화면">
      <Text style={styles.title} accessibilityRole="header">
        전투 화면
      </Text>
      {OPTIONS.map(({ id, description }) => {
        const selected = theme.id === id;
        const sample = HUD_THEMES[id];
        return (
          <Pressable
            key={id}
            testID={`hud-theme-${id}`}
            accessibilityRole="radio"
            // iOS 보이스오버가 "선택됨"으로 읽게 selected도 같이 준다
            accessibilityState={{ checked: selected, selected }}
            accessibilityLabel={`${sample.label}. ${description}`}
            onPress={() => setTheme(id)}
            style={({ pressed }) => [styles.option, selected && styles.optionSelected, pressed && styles.optionPressed]}
          >
            <View style={[styles.radio, selected && styles.radioOn]}>{selected && <View style={styles.radioDot} />}</View>
            {/* 미리보기: 그 테마의 글자색·판으로 "00:38" */}
            <View style={[styles.preview, { backgroundColor: sample.panel ?? '#3a3f45' }]}>
              <Text style={[styles.previewText, { color: sample.text }, sample.textShadow]}>00:38</Text>
            </View>
            <View style={styles.texts}>
              <Text style={styles.label}>{sample.label}</Text>
              {/* 골라진 칸(초록 바탕) 위에서도 4.5:1이 되게 밝은 글자색 */}
              <Text style={[styles.description, selected && styles.descriptionSelected]}>{description}</Text>
            </View>
          </Pressable>
        );
      })}
      <Text style={styles.hint}>다음 전투부터 바로 바뀌어요. 이 폰에만 저장돼요.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { padding: 16, borderRadius: 8, backgroundColor: colors.panel, gap: 10 },
  title: { color: colors.text, fontSize: 16, fontWeight: '700' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 6, borderWidth: 1, borderColor: colors.line, minHeight: 56 },
  optionSelected: { borderColor: colors.accent, backgroundColor: colors.accentTint },
  optionPressed: { opacity: 0.8 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.accent },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent },
  // 야간 작전 판은 카드 바탕과 거의 같은 색이라 테두리로 경계를 보인다
  preview: { width: 64, height: 36, borderRadius: 4, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line },
  previewText: { fontSize: 16, fontWeight: '700', fontFamily: fonts.mono },
  texts: { flex: 1, gap: 2 },
  label: { color: colors.text, fontSize: 15, fontWeight: '700' },
  description: { color: colors.subtext, fontSize: 13 },
  descriptionSelected: { color: colors.muted },
  hint: { color: colors.subtext, fontSize: 13 },
});
