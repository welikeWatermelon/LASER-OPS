import { Platform, StyleSheet } from 'react-native';

/**
 * 야간 투시경 톤 (디자인팀이 고른 무드: 초록 형광 HUD, 주사선, REC 표시, 터미널 로그식 기록).
 * 디자인팀 확정 시안이 오면 이 값만 바꾸면 화면 전체가 따라가게 색·글꼴은 여기서만 정한다.
 */
export const colors = {
  background: '#020803',
  panel: '#061309',
  panelHighlight: '#0b2413',
  /** 형광 초록. 강조·선택·주요 버튼 */
  accent: '#3dff7a',
  /** 강조 위에 올리는 어두운 글자 */
  onAccent: '#021006',
  /** 테두리·구분선 (패널 위 3:1 이상) */
  line: '#2f6e42',
  text: '#d4ffe0',
  subtext: '#5f9c70',
  muted: '#a6dab4',
  success: '#3dff7a',
  /** 위험·오류·REC·피격·상대 */
  danger: '#ff4b4b',
  /** 강조·위험 색을 옅게 깐 바탕 */
  accentTint: 'rgba(61, 255, 122, 0.16)',
  dangerTint: 'rgba(255, 75, 75, 0.12)',
  warn: '#ffd24d',
  star: '#ffd24d',
} as const;

/** HUD·숫자·제목용 고정폭 글꼴 (한글은 시스템 글꼴로 이어 그린다) */
export const fonts = {
  mono: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
} as const;

export const common = StyleSheet.create({
  title: { color: colors.accent, fontSize: 28, fontWeight: '800', letterSpacing: 4, fontFamily: fonts.mono },
  heading: { color: colors.text, fontSize: 20, fontWeight: '700', letterSpacing: 1 },
  body: { color: colors.muted, fontSize: 14 },
  /** 주요 버튼: 형광 테두리 + 옅은 초록 바탕 */
  button: {
    alignSelf: 'flex-start',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.accentTint,
  },
  buttonSecondary: {
    alignSelf: 'flex-start',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.panelHighlight,
  },
  buttonPressed: { opacity: 0.7 },
  buttonDisabled: { opacity: 0.35 },
  buttonLabel: { color: colors.accent, fontSize: 16, fontWeight: '700', letterSpacing: 1 },
  /** 보조 버튼 글자: 주요 버튼(형광)과 구분되게 차분한 색 */
  buttonSecondaryLabel: { color: colors.muted, fontSize: 16, fontWeight: '700', letterSpacing: 1 },
  /** 위험한 버튼 (탈퇴) */
  buttonDanger: {
    alignSelf: 'flex-start',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: colors.dangerTint,
  },
  buttonDangerLabel: { color: colors.danger, fontSize: 16, fontWeight: '700' },
  /** 입력칸·칩·탭·카드의 기본 테두리 (선택돼도 크기가 바뀌지 않게 항상 1px) */
  outlined: { borderWidth: 1, borderColor: colors.line },
  /** 선택된 칩·탭·카드 (outlined와 함께 쓴다) */
  selected: { backgroundColor: colors.accentTint, borderColor: colors.accent },
  /** 입력칸 공통 */
  input: { color: colors.text, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.background },
});
