import * as THREE from 'three';

import { renderTwoPass } from '../twoPass';

/** R3F native가 하는 것처럼 gl.render를 감싸 매번 endFrameEXP를 부르는 가짜 gl */
function fakeGl() {
  const log: string[] = [];
  const context = { endFrameEXP: () => log.push('present') };
  const gl = {
    autoClear: true,
    getContext: () => context,
    clear: () => log.push('clear'),
    clearDepth: () => log.push('clearDepth'),
    render: (scene: THREE.Scene) => {
      log.push(`render:${scene.name}`);
      context.endFrameEXP();
    },
  };
  return { gl: gl as unknown as THREE.WebGLRenderer, log, context };
}

test('한 프레임에 적 세계 → 깊이 지우기 → 총, 화면 넘기기는 마지막에 한 번', () => {
  const { gl, log, context } = fakeGl();
  const before = context.endFrameEXP;
  const world = new THREE.Scene();
  world.name = 'world';
  const gun = new THREE.Scene();
  gun.name = 'gun';
  renderTwoPass(gl, world, new THREE.PerspectiveCamera(), gun, new THREE.PerspectiveCamera());
  expect(log).toEqual(['clear', 'render:world', 'clearDepth', 'render:gun', 'present']);
  expect(gl.autoClear).toBe(false);
  expect(context.endFrameEXP).toBe(before);
});

test('첫 장면에서 에러가 나도 화면 넘기기 함수는 되돌려 놓는다', () => {
  const { gl, context } = fakeGl();
  const before = context.endFrameEXP;
  (gl as unknown as { render: () => void }).render = () => {
    throw new Error('GL');
  };
  expect(() => renderTwoPass(gl, new THREE.Scene(), new THREE.PerspectiveCamera(), new THREE.Scene(), new THREE.PerspectiveCamera())).toThrow('GL');
  expect(context.endFrameEXP).toBe(before);
});
