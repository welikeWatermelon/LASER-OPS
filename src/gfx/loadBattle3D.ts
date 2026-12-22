import type * as Battle3DModule from './Battle3D';
import { installHermesPolyfills } from './hermesPolyfills';

type ErrorHandler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsLike = { getGlobalHandler(): ErrorHandler; setGlobalHandler(handler: ErrorHandler): void };

/**
 * 모듈을 불러오되, 불러오다 실패하면 앱을 멈추지 않고 null을 돌려준다.
 * Metro는 다른 모듈을 불러오는 중이 아닐 때 부른 require의 에러를 던지지 않고 ErrorUtils.reportFatalError로 보낸 뒤
 * undefined를 돌려준다 (@expo/cli metro-require guardedLoadModule). 그래서 try/catch만으로는 못 잡고,
 * 불러오는 동안만 전역 에러 처리기를 바꿔 끼워서 받는다.
 */
export function loadSafely<T>(load: () => T | undefined, isUsable: (mod: T) => boolean, errorUtils: ErrorUtilsLike | undefined): T | null {
  const previous = errorUtils?.getGlobalHandler();
  let failure: unknown = null;
  let mod: T | undefined;
  errorUtils?.setGlobalHandler((error) => {
    failure = error ?? new Error('모듈을 불러오지 못했어요');
  });
  try {
    mod = load();
  } catch (error) {
    failure = error;
  } finally {
    if (previous) errorUtils?.setGlobalHandler(previous);
  }
  if (failure || mod === undefined || mod === null || !isUsable(mod)) {
    // 어느 파일·함수에서 났는지 보이게 호출 경로를 같이 남긴다 (Metro 터미널에 그대로 찍힌다)
    const stack = failure instanceof Error && failure.stack ? `\n${failure.stack.split('\n').slice(0, 15).join('\n')}` : '';
    // 모듈은 불러왔는데 다른 곳에서 보고된 에러인지도 구분하게 (loaded=true면 불러오기 자체는 끝남)
    console.warn(`[gfx] 3D를 불러오지 못해 2D로 그려요 (loaded=${mod != null}): ${String(failure)}${stack}`);
    return null;
  }
  return mod;
}

/**
 * 3D(three.js·R3F)를 처음 쓸 때 불러온다. 불러오다 실패하면(라이브러리가 iPhone에서 안 도는 코드를 품은 경우 등)
 * null을 돌려주고 전투 화면은 2D로 이어 간다. 에러 경계는 그리는 중의 에러만 잡고, 파일을 불러오는 순간의 에러는 못 잡는다.
 * (2026-12-22: three의 CJS 파일 때문에 전투 화면 자체가 열리지 않은 적이 있다)
 */
let cached: typeof Battle3DModule | null | undefined;

export function loadBattle3D(): typeof Battle3DModule | null {
  if (cached === undefined) {
    // 3D 라이브러리를 불러오기 전에 채운다 (불러오는 순간 쓰는 라이브러리가 있어도 되게)
    installHermesPolyfills();
    cached = loadSafely(
      () => require('./Battle3D') as typeof Battle3DModule | undefined,
      (mod) => typeof mod.Battle3D === 'object' || typeof mod.Battle3D === 'function',
      (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils,
    );
  }
  return cached;
}
