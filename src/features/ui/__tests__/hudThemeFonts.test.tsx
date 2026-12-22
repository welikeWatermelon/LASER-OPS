jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
// 글꼴마다 불러오기 성공 여부를 테스트가 정한다
const mockLoaded = { barlow: true, noto: true };
jest.mock('expo-font', () => ({
  ...jest.requireActual('expo-font'),
  useFonts: (map: Record<string, unknown>) => [Object.keys(map).some((k) => k.startsWith('Noto')) ? mockLoaded.noto : mockLoaded.barlow],
}));

import { render } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { BARLOW, type HudTheme, HudThemeProvider, NOTO_KR_HUD, useHudTheme } from '../hudTheme';

let seen: HudTheme | null = null;
function Probe() {
  seen = useHudTheme().theme;
  return null;
}

const system = Platform.select({ ios: 'System', default: 'sans-serif' });

test.each([
  { barlow: true, noto: true, number: BARLOW.bold, label: NOTO_KR_HUD.bold },
  // 한글 글꼴만 실패해도 숫자는 Barlow 그대로
  { barlow: true, noto: false, number: BARLOW.bold, label: system },
  { barlow: false, noto: true, number: system, label: NOTO_KR_HUD.bold },
  { barlow: false, noto: false, number: system, label: system },
])('Barlow $barlow · Noto $noto → 숫자 $number, 한글 $label', async ({ barlow, noto, number, label }) => {
  mockLoaded.barlow = barlow;
  mockLoaded.noto = noto;
  await render(
    <HudThemeProvider>
      <Probe />
    </HudThemeProvider>,
  );
  expect(seen!.numberFont.bold).toBe(number);
  expect(seen!.labelFont.bold).toBe(label);
});
