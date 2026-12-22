// 쓰는 굵기 두 개만 굵기별 경로로 불러온다 (패키지 첫 파일을 부르면 18개 굵기 1.8MB가 전부 앱에 들어간다)
import { BarlowCondensed_600SemiBold } from '@expo-google-fonts/barlow-condensed/600SemiBold';
import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed/700Bold';
import { useFonts } from 'expo-font';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, type TextStyle } from 'react-native';

/**
 * 전투 HUD 테마 (dev/orders/002, 디자인 "HUD v2 명세" 1번 표).
 * - v2: 흰색 실사 FPS 톤. 판(panel) 대신 글자 그림자로 밝은 벽 위에서도 읽히게 한다 (기본)
 * - nightOps: v1 야간 투시경(초록) 값. "야간 작전" 모드·스킨으로 남긴다
 * 테마 하나를 바꾸면 전투 화면 전체가 바뀌도록, 전투 화면의 색·글꼴은 여기서만 정한다.
 * (홈·결과 등 메뉴 화면의 색은 theme.ts. 다음 디자인 지시에서 바꾼다)
 */
export type HudThemeId = 'v2' | 'nightOps';

export type HudTheme = {
  id: HudThemeId;
  /** 화면 이름 (설정에 보일 때) */
  label: string;
  /** 모든 글자·버튼 테두리·탄약 칸·HP */
  text: string;
  /** 버튼 테두리 (글자보다 살짝 옅게) */
  buttonBorder: string;
  /** 원형 버튼 안쪽 */
  buttonBg: string;
  /** 누르고 있는 FIRE 버튼 바탕과 그 위 글자 */
  buttonActiveBg: string;
  buttonActiveText: string;
  /** 콤보, 탄약 부족, 보스 약점 */
  accent: string;
  /** 적 위 조준점, 처치 표시, 피격, 조준당함 경고, 보스 HP */
  danger: string;
  /** 빈 탄약 칸 */
  empty: string;
  /** 막대 바탕 (진행·콤보·HP) */
  track: string;
  /** 가늠쇠 야광점 */
  sight: string;
  /** 글자 그림자 (RN은 그림자 하나만 그린다: 명세의 첫 그림자 0 1 2 .85) */
  textShadow: Pick<TextStyle, 'textShadowColor' | 'textShadowOffset' | 'textShadowRadius'>;
  /** 글자 묶음 뒤 반투명 판. v2는 없음(그림자로 대신), 야간 작전은 v1처럼 판 */
  panel: string | null;
  /** 카메라 화면 위 색 막. v2는 없음 */
  cameraTint: string | null;
  /** 화면 가장자리 어둡게 */
  vignette: string;
  /** 피격 때 가장자리 */
  hurtEdge: string;
  /** 숫자·영문 글꼴 (불러오기 전에는 시스템 글꼴) */
  /** custom: 굵기별 글꼴 파일(Barlow). 시스템 글꼴이면 fontWeight로 굵기를 준다 */
  numberFont: { semibold: string; bold: string; custom?: boolean };
  /** 한글이 든 글자 (디자인 명세: Noto Sans KR). HUD에 나오는 글자만 남긴 파일이라 빠진 글자는 기기가 시스템 글꼴로 대신 그린다 */
  labelFont: { semibold: string; bold: string; custom?: boolean };
};

/** Barlow Condensed (expo-font로 불러옴, _layout.tsx). 이름은 @expo-google-fonts/barlow-condensed와 같아야 한다 */
export const BARLOW = { semibold: 'BarlowCondensed_600SemiBold', bold: 'BarlowCondensed_700Bold', custom: true } as const;
/** Noto Sans KR, 전투 HUD 글자만 남긴 것 (assets/fonts, npm run make:hud-font) */
export const NOTO_KR_HUD = { semibold: 'NotoSansKR-HUD-SemiBold', bold: 'NotoSansKR-HUD-Bold', custom: true } as const;
const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }) as string;

export const HUD_THEMES: Record<HudThemeId, HudTheme> = {
  v2: {
    id: 'v2',
    label: '기본 (실사)',
    text: '#FFFFFF',
    buttonBorder: 'rgba(255, 255, 255, 0.9)',
    buttonBg: 'rgba(0, 0, 0, 0.28)',
    buttonActiveBg: 'rgba(255, 255, 255, 0.92)',
    buttonActiveText: '#111214',
    accent: '#FFC400',
    danger: '#FF3B30',
    empty: 'rgba(255, 255, 255, 0.28)',
    track: 'rgba(0, 0, 0, 0.35)',
    sight: '#B8FFB0',
    textShadow: { textShadowColor: 'rgba(0, 0, 0, 0.85)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
    panel: null,
    cameraTint: null,
    vignette: 'rgba(0, 0, 0, 0.28)',
    hurtEdge: 'rgba(200, 20, 20, 0.55)',
    numberFont: BARLOW,
    labelFont: NOTO_KR_HUD,
  },
  nightOps: {
    id: 'nightOps',
    label: '야간 작전',
    text: '#3DFF7A',
    buttonBorder: '#3DFF7A',
    buttonBg: 'rgba(61, 255, 122, 0.14)',
    buttonActiveBg: '#3DFF7A',
    buttonActiveText: '#021006',
    accent: '#FFD24D',
    danger: '#FF4B4B',
    empty: 'rgba(61, 255, 122, 0.25)',
    track: 'rgba(3, 10, 6, 0.55)',
    sight: '#3DFF7A',
    textShadow: { textShadowColor: 'transparent', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 0 },
    panel: 'rgba(3, 10, 6, 0.55)',
    cameraTint: 'rgba(18, 255, 90, 0.2)',
    vignette: 'rgba(0, 8, 2, 0.85)',
    hurtEdge: 'rgba(255, 75, 75, 0.45)',
    numberFont: { semibold: MONO, bold: MONO },
    labelFont: NOTO_KR_HUD,
  },
};

export const DEFAULT_HUD_THEME: HudThemeId = 'v2';
const STORAGE_KEY = 'laserops.hudTheme';

export const isHudThemeId = (v: unknown): v is HudThemeId => v === 'v2' || v === 'nightOps';

type HudThemeContextValue = { theme: HudTheme; setTheme: (id: HudThemeId) => void };
const HudThemeContext = createContext<HudThemeContextValue>({ theme: HUD_THEMES[DEFAULT_HUD_THEME], setTheme: () => {} });

/** 글꼴을 아직 못 불러왔으면 시스템 글꼴 (불러오지 않은 글꼴 이름을 쓰면 경고가 난다) */
const SYSTEM_NUMBER_FONT = {
  semibold: Platform.select({ ios: 'System', default: 'sans-serif' }) as string,
  bold: Platform.select({ ios: 'System', default: 'sans-serif' }) as string,
};

/** 고른 테마를 폰에 기억한다. 고르는 곳은 설정 화면의 "전투 화면" 칸 (src/features/settings/HudThemePicker.tsx) */
export function HudThemeProvider({ children }: { children: ReactNode }) {
  const [id, setId] = useState<HudThemeId>(DEFAULT_HUD_THEME);
  // 숫자 글꼴: 불러오는 동안·실패해도 화면은 그대로 (시스템 글꼴)
  // 숫자 글꼴과 한글 글꼴을 따로 불러온다: 한쪽이 실패해도 다른 쪽은 쓴다
  const [numbersLoaded] = useFonts({ BarlowCondensed_600SemiBold, BarlowCondensed_700Bold });
  const [labelsLoaded] = useFonts({
    [NOTO_KR_HUD.semibold]: require('../../../assets/fonts/NotoSansKR-HUD-600SemiBold.ttf'),
    [NOTO_KR_HUD.bold]: require('../../../assets/fonts/NotoSansKR-HUD-700Bold.ttf'),
  });
  // 저장값을 읽기 전에 사용자가 고르면 그 선택이 이긴다
  const userChosen = useRef(false);
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (alive && !userChosen.current && isHudThemeId(saved)) setId(saved);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const setTheme = useCallback((next: HudThemeId) => {
    userChosen.current = true;
    setId(next);
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {});
  }, []);
  const value = useMemo(() => {
    const base = HUD_THEMES[id];
    // 불러오기 전·실패한 글꼴은 시스템 글꼴 (불러오지 않은 이름을 쓰면 경고가 난다)
    const theme: HudTheme = {
      ...base,
      numberFont: base.numberFont === BARLOW && !numbersLoaded ? SYSTEM_NUMBER_FONT : base.numberFont,
      labelFont: labelsLoaded ? base.labelFont : SYSTEM_NUMBER_FONT,
    };
    return { theme, setTheme };
  }, [id, setTheme, numbersLoaded, labelsLoaded]);
  return <HudThemeContext.Provider value={value}>{children}</HudThemeContext.Provider>;
}

export const useHudTheme = () => useContext(HudThemeContext);
