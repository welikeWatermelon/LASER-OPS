import type * as THREE from 'three';

type PresentingContext = { endFrameEXP?: () => void };

/**
 * 적 세계 → 깊이 지우기 → 총 장면을 한 프레임에 그린다.
 * R3F native는 gl.render를 감싸 부를 때마다 context.endFrameEXP()로 화면을 넘긴다. 첫 장면에서 넘기면
 * 총 없는 화면이 한 번 나가고 깜빡이므로, 첫 장면 동안만 endFrameEXP를 비워 두고 마지막에 한 번만 넘긴다.
 * (three 0.188의 render는 생성자에서 붙는 함수라 prototype으로 우회할 수 없다)
 */
export function renderTwoPass(gl: THREE.WebGLRenderer, world: THREE.Scene, worldCam: THREE.Camera, overlay: THREE.Scene, overlayCam: THREE.Camera) {
  const context = gl.getContext() as unknown as PresentingContext;
  const present = context.endFrameEXP;
  gl.autoClear = false;
  gl.clear();
  context.endFrameEXP = () => {};
  try {
    gl.render(world, worldCam);
  } finally {
    context.endFrameEXP = present;
  }
  gl.clearDepth();
  gl.render(overlay, overlayCam);
}
