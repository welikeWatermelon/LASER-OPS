import { StyleSheet } from 'react-native';

/** 화면 공통 색. 디자인 확정 전 임시 (어두운 바탕 + 빨간 강조) */
export const colors = {
  background: '#05070a',
  panel: '#11161d',
  panelHighlight: '#1f2a36',
  accent: '#ff3b3b',
  text: '#f0f6fc',
  subtext: '#8b949e',
  muted: '#c9d1d9',
  success: '#3fb950',
} as const;

export const common = StyleSheet.create({
  title: { color: colors.accent, fontSize: 28, fontWeight: '800', letterSpacing: 2 },
  heading: { color: colors.text, fontSize: 20, fontWeight: '700' },
  body: { color: colors.muted, fontSize: 14 },
  button: { alignSelf: 'flex-start', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 8, backgroundColor: colors.accent },
  buttonSecondary: { alignSelf: 'flex-start', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 8, backgroundColor: colors.panelHighlight },
  buttonPressed: { opacity: 0.7 },
  buttonDisabled: { opacity: 0.4 },
  buttonLabel: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
