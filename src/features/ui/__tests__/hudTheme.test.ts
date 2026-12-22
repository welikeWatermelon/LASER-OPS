jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-font', () => ({ ...jest.requireActual('expo-font'), useFonts: () => [true] }));

import { DEFAULT_HUD_THEME, HUD_THEMES, isHudThemeId } from '../hudTheme';

describe('전투 HUD 테마 (디자인 HUD v2 명세 1번 표)', () => {
  test('기본은 v2 흰색 실사 톤, 명세 값 그대로', () => {
    expect(DEFAULT_HUD_THEME).toBe('v2');
    expect(HUD_THEMES.v2).toMatchObject({ text: '#FFFFFF', accent: '#FFC400', danger: '#FF3B30', empty: 'rgba(255, 255, 255, 0.28)', sight: '#B8FFB0', panel: null, cameraTint: null });
    expect(HUD_THEMES.v2.textShadow.textShadowColor).toBe('rgba(0, 0, 0, 0.85)');
  });

  test('야간 작전은 v1 초록 값과 글자 뒤 판을 보존', () => {
    expect(HUD_THEMES.nightOps).toMatchObject({ text: '#3DFF7A', panel: 'rgba(3, 10, 6, 0.55)' });
    expect(HUD_THEMES.nightOps.cameraTint).not.toBeNull();
  });

  test('저장된 값 검사', () => {
    expect(isHudThemeId('v2')).toBe(true);
    expect(isHudThemeId('nightOps')).toBe(true);
    expect(isHudThemeId('pink')).toBe(false);
    expect(isHudThemeId(null)).toBe(false);
  });
});
