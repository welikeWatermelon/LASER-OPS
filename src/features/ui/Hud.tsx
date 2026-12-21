import { memo, useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, type StyleProp, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { colors, fonts } from './theme';

/** 화면 전체에 깔리는 주사선 (터치를 막지 않는다) */
export const Scanlines = memo(function Scanlines() {
  const { height } = useWindowDimensions();
  const count = Math.ceil(height / 4);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.line, { top: i * 4 }]} />
      ))}
    </View>
  );
});

/** 깜빡이는 ● REC 표시 (네이티브 애니메이션. 동작 줄이기를 켜면 깜빡이지 않는다) */
export function RecBadge({ label = 'REC' }: { label?: string }) {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled || reduce) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(opacity, { toValue: 0.15, duration: 1, delay: 700, useNativeDriver: true }),
          Animated.timing(opacity, { toValue: 1, duration: 1, delay: 700, useNativeDriver: true }),
        ]),
      );
      loop.start();
    });
    return () => {
      cancelled = true;
      loop?.stop();
    };
  }, [opacity]);
  return (
    <View style={styles.rec} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[styles.dot, { opacity }]} />
      <Text style={styles.recLabel}>{label}</Text>
    </View>
  );
}

/** 네 모서리 괄호 (조준경 틀) */
export function Brackets({ style, color = colors.accent, size = 18 }: { style?: StyleProp<ViewStyle>; color?: string; size?: number }) {
  const corner = { width: size, height: size, borderColor: color, position: 'absolute' as const };
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <View style={[corner, { top: 0, left: 0, borderTopWidth: 2, borderLeftWidth: 2 }]} />
      <View style={[corner, { top: 0, right: 0, borderTopWidth: 2, borderRightWidth: 2 }]} />
      <View style={[corner, { bottom: 0, left: 0, borderBottomWidth: 2, borderLeftWidth: 2 }]} />
      <View style={[corner, { bottom: 0, right: 0, borderBottomWidth: 2, borderRightWidth: 2 }]} />
    </View>
  );
}

/** 터미널 로그 한 줄 모양의 작은 글씨 ("> SYS // 연결됨") */
export function LogLine({ children, tone = 'normal' }: { children: string; tone?: 'normal' | 'warn' | 'danger' }) {
  return (
    <Text accessibilityLabel={children} style={[styles.log, tone === 'warn' && styles.logWarn, tone === 'danger' && styles.logDanger]}>
      {`> ${children}`}
    </Text>
  );
}

const styles = StyleSheet.create({
  line: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: 'rgba(61, 255, 122, 0.05)' },
  rec: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger },
  recLabel: { color: colors.danger, fontSize: 12, fontWeight: '800', fontFamily: fonts.mono, letterSpacing: 2 },
  log: { color: colors.subtext, fontSize: 12, fontFamily: fonts.mono },
  logWarn: { color: colors.warn },
  logDanger: { color: colors.danger },
});
