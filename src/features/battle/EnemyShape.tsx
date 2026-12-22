import { StyleSheet, Text, View } from 'react-native';

import type { HudTheme } from '@/features/ui/hudTheme';
import { colors } from '@/features/ui/theme';
import type { EnemyRole } from '@/game/enemyBehavior';

/**
 * 적 종류별 모양 (SGL-01). 사람이 아닌 기계로 그린다 (1:1에서 실제 사람을 조준하므로 헷갈리지 않게).
 * 확정 디자인이 오면 이 파일만 바꾼다 (design/orders/002).
 * 그림은 명중 판정 원(지름 size) 안에 들어가게 그린다. 그림 위를 조준했는데 빗나가면 안 되기 때문이다.
 * @param size 판정 반지름 기준 지름(px)
 * @param color 테두리 색 (평소 흰 형광, 조준·공격 직전엔 빨강)
 * @param charging 공격 직전
 */
export function EnemyShape({ role, size, color, charging, theme }: { role: EnemyRole; size: number; color: string; charging: boolean; theme?: HudTheme }) {
  // v2(실사): 어두운 금속 몸체 + 빨간 센서. 야간 작전: 형광 윤곽 + 빛 번짐
  const real = theme?.id === 'v2';
  const fill = real ? (charging ? '#5A2A28' : '#3A3D40') : charging ? 'rgba(255, 75, 75, 0.28)' : 'rgba(212, 255, 224, 0.12)';
  const glow = real
    ? { shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } }
    : { shadowColor: charging ? colors.danger : colors.accent, shadowOpacity: 0.9, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } };
  const sensor = real ? (theme?.danger ?? colors.danger) : charging ? colors.danger : colors.text;

  switch (role) {
    case 'RANGED':
      // 마름모 몸체 + 긴 총열 (멀리서 멈춰 쏘는 저격 드론)
      return (
        <View style={styles.center}>
          <View style={[styles.box, glow, { width: size * 0.62, height: size * 0.62, borderColor: color, backgroundColor: fill, transform: [{ rotate: '45deg' }] }]} />
          <View style={[styles.abs, { width: 3, height: size * 0.22, top: size * 0.72, backgroundColor: color }]} />
          <View style={[styles.abs, styles.dot, { width: size * 0.2, height: size * 0.2, borderRadius: size * 0.1, backgroundColor: sensor }]} />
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
                top: size * 0.16,
                borderLeftWidth: size * 0.42,
                borderRightWidth: size * 0.42,
                borderTopWidth: size * 0.72,
                borderLeftColor: 'transparent',
                borderRightColor: 'transparent',
                borderTopColor: real && color !== theme?.danger ? fill : color,
              },
            ]}
          />
          <View
            style={[styles.abs, { width: size * 0.36, height: size * 0.26, top: size * 0.24, backgroundColor: charging ? 'rgba(255,75,75,0.6)' : 'rgba(2,8,3,0.55)' }]}
          />
          <Text style={[styles.abs, styles.chevron, { top: size * 0.22, fontSize: Math.max(9, size * 0.2), color: colors.background }]}>︾</Text>
        </View>
      );
    case 'TANK':
      // 두꺼운 사각 장갑 + 안쪽 판 (느리고 단단함)
      return (
        <View style={styles.center}>
          <View
            style={[
              styles.box,
              glow,
              { width: size * 0.7, height: size * 0.7, borderWidth: Math.max(3, size * 0.07), borderColor: color, backgroundColor: fill, borderRadius: size * 0.1 },
            ]}
          >
            <View style={[styles.plate, { width: size * 0.34, height: size * 0.34, borderColor: color }]} />
          </View>
        </View>
      );
    case 'BOSS':
      // 큰 이중 고리 + 마름모 코어 (지휘 기체)
      return (
        <View style={[styles.box, glow, { width: size, height: size, borderRadius: size / 2, borderWidth: 3, borderColor: color, backgroundColor: fill }]}>
          <View style={[styles.box, { width: size * 0.68, height: size * 0.68, borderRadius: size * 0.34, borderWidth: 2, borderColor: color }]}>
            <View
              style={[styles.dot, { width: size * 0.22, height: size * 0.22, backgroundColor: charging ? colors.danger : colors.warn, transform: [{ rotate: '45deg' }] }]}
            />
          </View>
        </View>
      );
    case 'DRONE':
    default:
      // 둥근 몸체 + 코어 + 양 날개 (정찰 드론)
      return (
        <View style={styles.center}>
          <View style={[styles.box, glow, { width: size, height: size, borderRadius: size / 2, borderColor: color, backgroundColor: fill }]}>
            <View style={[styles.dot, { width: size * 0.32, height: size * 0.32, borderRadius: size * 0.16, backgroundColor: sensor }]} />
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
});
