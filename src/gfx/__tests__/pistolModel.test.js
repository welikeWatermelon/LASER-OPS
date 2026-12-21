// 노드 파일 읽기라 타입 검사(tsconfig) 밖에 두려고 .js로 둔다
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const { GLTFLoader } = require('three/examples/jsm/loaders/GLTFLoader.js');

const { GUN_CLIPS } = require('../gunAnimator');
const { aimOffsetOf } = require('../modelUtils');

/** 앱이 쓰는 three의 GLTFLoader로 자리 표시 총을 실제로 읽어 본다 (기기 없이 할 수 있는 확인) */
async function loadGlb(rel) {
  const buf = readFileSync(join(__dirname, '..', '..', '..', 'assets', 'models', rel));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((resolve, reject) => new GLTFLoader().parse(ab, '', resolve, reject));
}

test('자리 표시 총: 7개 클립이 이름대로 있고, AimIn 끝 자세만큼 정조준 위치가 나온다', async () => {
  const gltf = await loadGlb('weapon/pistol.glb');
  expect(gltf.animations.map((a) => a.name).sort()).toEqual([...GUN_CLIPS].sort());
  const dur = Object.fromEntries(gltf.animations.map((a) => [a.name, Math.round(a.duration * 1000)]));
  expect(dur).toMatchObject({ Fire: 150, FireEmpty: 200, Reload: 1600, ReloadEmpty: 2100, AimIn: 200, AimOut: 200 });
  const offset = aimOffsetOf(gltf.scene, gltf.animations.find((a) => a.name === 'AimIn'));
  // 허리 (0.11, -0.13, -0.34) → 정조준 (0, -0.085, -0.3)
  expect(offset.x).toBeCloseTo(-0.11, 3);
  expect(offset.y).toBeCloseTo(0.045, 3);
  // 계산 뒤 모델은 원래 자세로
  expect(gltf.scene.children[0].position.x).toBeCloseTo(0.11, 3);
});

test.each(['enemy/drone/model.glb', 'enemy/sentry/model.glb', 'enemy/dog/model.glb', 'enemy/tank/model.glb', 'enemy/mech/model.glb'])('%s 를 읽을 수 있다', async (rel) => {
  const gltf = await loadGlb(rel);
  expect(gltf.scene.children.length).toBeGreaterThan(0);
});
