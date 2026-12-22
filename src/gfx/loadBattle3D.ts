import type * as Battle3DModule from './Battle3D';

/**
 * 3D(three.js·R3F)를 처음 쓸 때 불러온다. 불러오다 실패하면(라이브러리가 iPhone에서 안 도는 코드를 품은 경우 등)
 * null을 돌려주고, 전투 화면은 2D로 이어 간다. 에러 경계는 그리는 중의 에러만 잡고, 파일을 불러오는 순간의 에러는 못 잡는다.
 * (2026-12-22: three의 CJS 파일 때문에 전투 화면 자체가 열리지 않은 적이 있다)
 */
let cached: typeof Battle3DModule | null | undefined;

export function loadBattle3D(): typeof Battle3DModule | null {
  if (cached === undefined) {
    try {
      cached = require('./Battle3D') as typeof Battle3DModule;
    } catch (error) {
      console.warn('[gfx] 3D를 불러오지 못해 2D로 그려요', error);
      cached = null;
    }
  }
  return cached;
}
