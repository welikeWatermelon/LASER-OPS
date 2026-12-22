jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-font', () => ({ ...jest.requireActual('expo-font'), useFonts: () => [true] }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { HudThemeProvider, useHudTheme } from '@/features/ui/hudTheme';

import { HudThemePicker } from '../HudThemePicker';

/** 전투 화면이 보는 것과 같은 테마를 같이 그려서, 고르면 바로 바뀌는지 본다 */
function CurrentTheme() {
  const { theme } = useHudTheme();
  return <Text testID="current">{theme.id}</Text>;
}

async function renderPicker() {
  await render(
    <HudThemeProvider>
      <HudThemePicker />
      <CurrentTheme />
    </HudThemeProvider>,
  );
}

beforeEach(async () => {
  await AsyncStorage.clear();
});

test('처음엔 기본(실사)이 골라져 있고, 야간 작전을 누르면 바로 바뀌고 폰에 저장된다', async () => {
  await renderPicker();
  expect(screen.getByTestId('hud-theme-v2').props.accessibilityState).toEqual({ checked: true, selected: true });
  expect(screen.getByTestId('hud-theme-nightOps').props.accessibilityState).toEqual({ checked: false, selected: false });

  await fireEvent.press(screen.getByTestId('hud-theme-nightOps'));
  expect(screen.getByTestId('current').props.children).toBe('nightOps');
  expect(screen.getByTestId('hud-theme-nightOps').props.accessibilityState).toEqual({ checked: true, selected: true });
  expect(await AsyncStorage.getItem('laserops.hudTheme')).toBe('nightOps');

  await fireEvent.press(screen.getByTestId('hud-theme-v2'));
  expect(screen.getByTestId('current').props.children).toBe('v2');
  expect(await AsyncStorage.getItem('laserops.hudTheme')).toBe('v2');
});

test('저장해 둔 야간 작전이 다시 열 때 골라져 있다', async () => {
  await AsyncStorage.setItem('laserops.hudTheme', 'nightOps');
  await renderPicker();
  expect(await screen.findByText('nightOps')).toBeTruthy();
  expect(screen.getByTestId('hud-theme-nightOps').props.accessibilityState).toEqual({ checked: true, selected: true });
});

test('읽기 쉬운 이름과 설명이 붙어 있다 (보이스오버)', async () => {
  await renderPicker();
  expect(screen.getByLabelText(/^야간 작전\. 초록 야간 투시경 톤/)).toBeTruthy();
  expect(screen.getByLabelText(/^기본 \(실사\)\. 흰 글자와 그림자/)).toBeTruthy();
});
