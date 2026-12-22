import { installTextDecoder } from './textDecoder';

/**
 * iPhone JS 엔진(Hermes)에 없는 것 중 three.js가 쓰는 것을 채운다. Battle3D가 three를 쓰기 전에 부른다.
 * - TextDecoder: GLTFLoader가 GLB 머리말을 읽을 때 (textDecoder.ts)
 * - FinalizationRegistry: three 0.18x WebGLRenderer가 지워진 도형·텍스처 기록을 정리할 때.
 *   Hermes에는 없어서 렌더러를 만드는 순간 멈춘다. 정리 알림만 안 오는 빈 것으로 채운다
 *   (전투 한 판 동안 쌓이는 기록은 작고, 판이 끝나면 렌더러째 사라진다)
 */
export function installHermesPolyfills() {
  installTextDecoder();
  const g = globalThis as { FinalizationRegistry?: unknown };
  if (typeof g.FinalizationRegistry === 'undefined') {
    g.FinalizationRegistry = class NoopFinalizationRegistry {
      register() {}
      unregister() {
        return false;
      }
    };
  }
}
