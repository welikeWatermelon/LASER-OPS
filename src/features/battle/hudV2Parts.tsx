import { memo } from 'react';
import { StyleSheet, Text, type TextStyle, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path, Rect } from 'react-native-svg';

import type { HudTheme } from '@/features/ui/hudTheme';

/**
 * HUD v2 조각들 (디자인 시안 "v2 · 흰색 실사 FPS", HudV2 아트보드).
 * 크기는 시안 pt 그대로. 색·글꼴은 HudTheme에서만 가져온다.
 */

/** 글자 안에 한글이 있는지 (children이 배열·숫자여도) */
export function hasHangul(children: React.ReactNode): boolean {
  if (typeof children === 'string') return /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(children);
  if (Array.isArray(children)) return children.some(hasHangul);
  return false;
}

/** HUD 글자. 한글이 있으면 한글 글꼴, 숫자·영문만이면 숫자 글꼴 (그림자·야간 작전 판까지 테마대로) */
export function HudText({
  theme,
  size,
  weight = 'bold',
  color,
  style,
  children,
  ...rest
}: {
  theme: HudTheme;
  size: number;
  weight?: 'semibold' | 'bold';
  color?: string;
  style?: TextStyle | (TextStyle | false | null | undefined)[];
  children: React.ReactNode;
  accessibilityLabel?: string;
  numberOfLines?: number;
}) {
  // 한글이 들어 있으면 한글 글꼴로 (Barlow에는 한글이 없다). 숫자·영문만 있으면 Barlow
  const font = hasHangul(children) ? theme.labelFont : theme.numberFont;
  return (
    <Text
      {...rest}
      style={[
        {
          color: color ?? theme.text,
          fontSize: size,
          fontFamily: font[weight],
          // 글꼴 파일 자체가 굵기를 가지면(Barlow·Noto 600·700) fontWeight를 주지 않는다 (Android에서 가짜 굵기·대체 글꼴 방지)
          ...(font.custom ? null : { fontWeight: weight === 'bold' ? ('700' as const) : ('600' as const) }),
          ...theme.textShadow,
        },
        theme.panel ? { backgroundColor: theme.panel, paddingHorizontal: 4 } : null,
        ...(Array.isArray(style) ? style : [style]),
      ]}
    >
      {children}
    </Text>
  );
}

/** 가로 막대 (진행·콤보·적 HP·보스 HP) */
export function Bar({ theme, width, height, ratio, color, border }: { theme: HudTheme; width: number; height: number; ratio: number; color: string; border?: string }) {
  const r = Math.max(0, Math.min(1, ratio));
  return (
    <View style={{ width, height, backgroundColor: theme.track, borderWidth: border ? 1 : 0, borderColor: border }}>
      <View style={{ width: `${r * 100}%`, height: '100%', backgroundColor: color }} />
    </View>
  );
}

/**
 * 조준점: 가운데 점 + 네 방향 눈금 (검은 테두리 위 흰/빨강).
 * locked면 빨강(적 위), spread면 눈금이 벌어짐(연사 중), aiming이면 좁게(정조준)
 */
export const Reticle = memo(function Reticle({ theme, locked, spread, aiming }: { theme: HudTheme; locked: boolean; spread: boolean; aiming: boolean }) {
  const color = locked ? theme.danger : theme.text;
  const [a, b] = spread ? [14, 25] : aiming ? [30, 36] : [24, 33];
  const ticks = `M40 ${a}v${b - a}M40 ${80 - b}v${b - a}M${a} 40h${b - a}M${80 - b} 40h${b - a}`;
  return (
    <Svg width={80} height={80} viewBox="0 0 80 80">
      <Path d={ticks} stroke="rgba(0,0,0,0.6)" strokeWidth={4} />
      <Path d={ticks} stroke={color} strokeWidth={2} />
      <Circle cx={40} cy={40} r={2} fill={color} stroke="rgba(0,0,0,0.6)" strokeWidth={1} />
    </Svg>
  );
});

/** 명중 ✕ (흰, 100ms) / 처치 ✕ (빨강, 250ms, 1.3배). 조준점 위에 겹친다 */
export function HitMarker({ theme, kill }: { theme: HudTheme; kill: boolean }) {
  const scale = kill ? 1.3 : 1;
  const d = 'M30 30 L36 36 M50 30 L44 36 M30 50 L36 44 M50 50 L44 44';
  return (
    <Svg width={80 * scale} height={80 * scale} viewBox="0 0 80 80">
      <Path d={d} stroke="rgba(0,0,0,0.6)" strokeWidth={5} strokeLinecap="round" />
      <Path d={d} stroke={kill ? theme.danger : theme.text} strokeWidth={2.5} strokeLinecap="round" />
    </Svg>
  );
}

/** 피격 방향 호: 조준점 둘레 반지름 100, angle(화면 기준, 0=오른쪽, π/2=아래) 쪽 ±32° */
export function HurtArc({ theme, angle }: { theme: HudTheme; angle: number }) {
  const r = 100;
  const c = 120;
  const span = (32 * Math.PI) / 180;
  const p = (t: number) => `${c + r * Math.cos(t)} ${c + r * Math.sin(t)}`;
  return (
    <Svg width={240} height={240} viewBox="0 0 240 240">
      <Path d={`M${p(angle - span)} A${r} ${r} 0 0 1 ${p(angle + span)}`} fill="none" stroke={theme.danger} strokeWidth={8} strokeLinecap="round" />
    </Svg>
  );
}

/** 화면 밖 적: 삼각형 + 거리. angle 방향을 가리킨다. 멈춰서 공격 중인 적은 빨강 */
export function OffscreenMarker({ theme, angle, distanceM, attacking }: { theme: HudTheme; angle: number; distanceM: number; attacking: boolean }) {
  return (
    <View style={styles.offscreen}>
      <View style={{ transform: [{ rotate: `${angle}rad` }] }}>
        <Svg width={18} height={18} viewBox="0 0 14 18">
          <Path d="M0 0 L14 9 L0 18 Z" fill={attacking ? theme.danger : theme.text} stroke="rgba(0,0,0,0.5)" />
        </Svg>
      </View>
      <HudText theme={theme} size={13} weight="semibold">{`${distanceM.toFixed(1)}m`}</HudText>
    </View>
  );
}

/** 원형 장전 진행 (장전 버튼 둘레) */
export function ProgressRing({ size, progress, color }: { size: number; progress: number; color: string }) {
  const r = size / 2 - 2;
  const len = 2 * Math.PI * r;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={StyleSheet.absoluteFill}>
      <Circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={4}
        strokeDasharray={`${len * Math.max(0, Math.min(1, progress))} ${len}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </Svg>
  );
}

/** 장전 아이콘 (원형 화살표) */
export function ReloadIcon({ color }: { color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 22 22">
      <Path d="M18 11 A7 7 0 1 1 15 5.3" fill="none" stroke={color} strokeWidth={2.2} />
      <Path d="M15 1 L15 6 L20 6" fill="none" stroke={color} strokeWidth={2.2} />
    </Svg>
  );
}

/** 일시정지 아이콘 */
export function PauseIcon({ color }: { color: string }) {
  return (
    <Svg width={14} height={16} viewBox="0 0 14 16">
      <Rect x={1} y={1} width={4} height={14} fill={color} />
      <Rect x={9} y={1} width={4} height={14} fill={color} />
    </Svg>
  );
}

/**
 * 1인칭 권총 + 장갑 낀 두 손 (2D 자리 표시. 3D 뷰모델이 붙으면 그쪽이 그린다).
 * 상태별 자세: 반동(fire), 장전(reload), 정조준(aim)
 */
export function GunSilhouette({ theme, pose, flash }: { theme: HudTheme; pose: 'idle' | 'fire' | 'reload' | 'aim'; flash: boolean }) {
  const transform =
    pose === 'reload'
      ? [{ translateY: 34 }, { rotate: '24deg' }]
      : pose === 'fire'
        ? [{ translateY: -6 }, { rotate: '-3deg' }]
        : pose === 'aim'
          ? [{ translateY: -14 }, { scale: 1.08 }]
          : [];
  return (
    <View style={{ width: 200, height: 180, transform }} pointerEvents="none">
      <Svg width={200} height={180} viewBox="0 0 200 180">
        {flash && (
          <Path d="M100 0 L107 15 L122 12 L111 23 L118 34 L104 29 L100 42 L96 29 L82 34 L89 23 L78 12 L93 15 Z" fill="#FFF3D6" stroke="#FFB347" strokeWidth={2} />
        )}
        <Path d="M84 100 H116 V180 H84 Z" fill="#232527" />
        <Path d="M66 46 L134 46 L138 104 L62 104 Z" fill="#2F3235" stroke="#1A1B1D" strokeWidth={2} />
        <Path d="M68 80 v18 M73 80 v18 M127 80 v18 M132 80 v18" stroke="#1A1B1D" strokeWidth={2} />
        <Rect x={68} y={34} width={26} height={14} rx={2} fill="#1E2022" />
        <Rect x={106} y={34} width={26} height={14} rx={2} fill="#1E2022" />
        <Circle cx={82} cy={41} r={2.2} fill={theme.sight} />
        <Circle cx={118} cy={41} r={2.2} fill={theme.sight} />
        <Rect x={97} y={26} width={6} height={12} fill="#1E2022" />
        <Circle cx={100} cy={29} r={2.8} fill={theme.sight} />
        <Path d="M14 180 C16 138 38 114 70 108 L92 112 L92 180 Z" fill="#26282A" stroke="#151617" strokeWidth={2} />
        <Path d="M186 180 C184 138 162 114 130 108 L108 112 L108 180 Z" fill="#26282A" stroke="#151617" strokeWidth={2} />
        <G>
          <Ellipse cx={80} cy={114} rx={18} ry={8} fill="#2E3133" transform="rotate(-18 80 114)" />
          <Ellipse cx={120} cy={114} rx={18} ry={8} fill="#2E3133" transform="rotate(18 120 114)" />
        </G>
      </Svg>
    </View>
  );
}

/** 저격형 조준선 (적 화면 위치 → 조준점) */
export function LaserLine({
  theme,
  from,
  to,
  width,
  height,
}: {
  theme: HudTheme;
  from: { x: number; y: number };
  to: { x: number; y: number };
  width: number;
  height: number;
}) {
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="rgba(255,59,48,0.35)" strokeWidth={7} />
      <Line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={theme.danger} strokeWidth={2} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  offscreen: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
