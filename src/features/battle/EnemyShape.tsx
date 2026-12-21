import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts } from '@/features/ui/theme';
import type { EnemyRole } from '@/game/enemyBehavior';

/**
 * 적 종류별 모양 (SGL-01). 사람이 아닌 기계로 그린다 (1:1에서 실제 사람을 조준하므로 헷갈리지 않게).
 * 확정 디자인이 오면 이 파일만 바꾼다 (design/orders/002).
 * @param size 판정 반지름 기준 지름(px)
 * @param color 테두리 색 (평소 흰 형광, 조준·공격 직전엔 빨강)
 * @param charging 공격 직전
 */
export function EnemyShape({ role, size, color, charging }: { role: EnemyRole; size: number; color: string; charging: boolean }) {
  const fill = charging ? 'rgba(255, 75, 75, 0.28)' : 'rgba(212, 255, 224, 0.12)';
  const glow = { shadowColor: charging ? colors.danger : colors.accent, shadowOpacity: 0.9, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } };

  switch (role) {
    case 'RANGED':
      // 마름모 몸체 + 긴 총열 (멀리서 멈춰 쏘는 저격 드론)
      return (
        <View style={styles.center}>
          <View style={[styles.box, glow, { width: size * 0.72, height: size * 0.72, borderColor: color, backgroundColor: fill, transform: [{ rotate: '45deg' }] }]} />
          <View style={[styles.abs, { width: 3, height: size * 0.55, top: size * 0.62, backgroundColor: color }]} />
          <View style={[styles.abs, styles.dot, { width: size * 0.2, height: size * 0.2, borderRadius: size * 0.1, backgroundColor: charging ? colors.danger : colors.text }]} />
        </View>
      );
    case 'CHARGER':
      // 아래(플레이어 쪽)를 향한 삼각형 + 꼬리 줄 (빠르게 돌격)
      return (
        <View style={styles.center}>
          <View
            style={[
              styles.abs,
              {
                width: 0,
                height: 0,
                borderLeftWidth: size / 2,
                borderRightWidth: size / 2,
                borderTopWidth: size * 0.85,
                borderLeftColor: 'transparent',
                borderRightColor: 'transparent',
                borderTopColor: charging ? colors.danger : color,
              },
            ]}
          />
          <View style={[styles.abs, { width: size * 0.5, height: size * 0.42, top: size * 0.04, backgroundColor: charging ? 'rgba(255,75,75,0.6)' : 'rgba(2,8,3,0.55)' }]} />
          <Text style={[styles.abs, styles.chevron, { top: -size * 0.42, fontSize: Math.max(10, size * 0.3), color }]}>︽</Text>
        </View>
      );
    case 'TANK':
      // 두꺼운 사각 장갑 + 안쪽 판 (느리고 단단함)
      return (
        <View style={[styles.box, glow, { width: size, height: size, borderWidth: Math.max(3, size * 0.08), borderColor: color, backgroundColor: fill, borderRadius: size * 0.12 }]}>
          <View style={[styles.plate, { width: size * 0.5, height: size * 0.5, borderColor: color }]} />
        </View>
      );
    case 'BOSS':
      // 큰 이중 고리 + 마름모 코어 (지휘 기체)
      return (
        <View style={[styles.box, glow, { width: size, height: size, borderRadius: size / 2, borderWidth: 3, borderColor: color, backgroundColor: fill }]}>
          <View style={[styles.box, { width: size * 0.68, height: size * 0.68, borderRadius: size * 0.34, borderWidth: 2, borderColor: color }]}>
            <View style={[styles.dot, { width: size * 0.22, height: size * 0.22, backgroundColor: charging ? colors.danger : colors.warn, transform: [{ rotate: '45deg' }] }]} />
          </View>
          <Text style={[styles.abs, styles.bossTag, { top: -size * 0.32 }]}>BOSS</Text>
        </View>
      );
    case 'DRONE':
    default:
      // 둥근 몸체 + 코어 + 양 날개 (정찰 드론)
      return (
        <View style={styles.center}>
          <View style={[styles.box, glow, { width: size, height: size, borderRadius: size / 2, borderColor: color, backgroundColor: fill }]}>
            <View style={[styles.dot, { width: size * 0.32, height: size * 0.32, borderRadius: size * 0.16, backgroundColor: charging ? colors.danger : colors.text }]} />
          </View>
          <View style={[styles.abs, styles.rotor, { left: -size * 0.18, top: size * 0.42, width: size * 0.3, backgroundColor: color }]} />
          <View style={[styles.abs, styles.rotor, { right: -size * 0.18, top: size * 0.42, width: size * 0.3, backgroundColor: color }]} />
        </View>
      );
  }
}

const styles = StyleSheet.create({
  center: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  abs: { position: 'absolute' },
  box: { borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dot: {},
  rotor: { height: 3 },
  plate: { borderWidth: 2, borderRadius: 2 },
  chevron: { fontWeight: '900' },
  bossTag: { color: colors.warn, fontFamily: fonts.mono, fontSize: 11, fontWeight: '900', letterSpacing: 3 },
});
