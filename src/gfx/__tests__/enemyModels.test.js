// 노드 파일 읽기라 타입 검사(tsconfig) 밖에 두려고 .js로 둔다
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const THREE = require('three');
const { GLTFLoader } = require('three/examples/jsm/loaders/GLTFLoader.js');

const { fitOf, mountModel } = require('../modelUtils');
const { yawToFace } = require('../enemyRig');

async function load(rel) {
  const buf = readFileSync(join(__dirname, '..', '..', '..', 'assets', 'models', rel));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((resolve, reject) => new GLTFLoader().parse(ab, '', resolve, reject));
}

/** EnemyLayer와 같은 방법으로 세계에 놓는다 */
async function place(file, radius, position, face = true) {
  const gltf = await load(`enemy/${file}/model.glb`);
  const mount = mountModel(gltf.scene, fitOf(gltf.scene), radius);
  mount.position.set(...position);
  mount.rotation.set(0, 0, face ? yawToFace(position) : 0);
  mount.updateMatrixWorld(true);
  return { mount, scene: gltf.scene };
}

const worldOf = (obj) => obj.getWorldPosition(new THREE.Vector3());

test.each([
  ['drone', 0.25],
  ['sentry', 0.3],
  ['dog', 0.3],
  ['tank', 0.45],
  ['mech', 0.7],
])('%s: 판정 구와 같은 자리·크기 (가운데 = 적 위치, 가장 긴 변 = 지름)', async (file, r) => {
  const p = [1.2, 4.3, -0.4];
  // 돌리면 축 정렬 상자가 커져서, 크기·가운데는 돌리지 않고 본다
  const { mount } = await place(file, r, p, false);
  const box = new THREE.Box3().setFromObject(mount);
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  expect(c.x).toBeCloseTo(p[0], 2);
  expect(c.y).toBeCloseTo(p[1], 2);
  expect(c.z).toBeCloseTo(p[2], 2);
  expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(2 * r, 3);
});

test.each([
  ['sentry', 'Barrel'],
  ['tank', 'Gun'],
  ['mech', 'Visor'],
])('%s: 앞(%s)이 플레이어(원점) 쪽을 보고, 위가 하늘(+z)이다', async (file, front) => {
  const p = [-2, 3.5, 0.2];
  const { mount, scene } = await place(file, 0.5, p);
  const center = new THREE.Box3().setFromObject(mount).getCenter(new THREE.Vector3());
  const f = worldOf(scene.getObjectByName(front));
  expect(f.length()).toBeLessThan(center.length());
  if (file === 'mech') expect(worldOf(scene.getObjectByName('Head')).z).toBeGreaterThan(center.z);
  if (file !== 'mech') expect(worldOf(scene.getObjectByName('Turret')).z).toBeGreaterThan(center.z - 0.05);
});

test('3D 적 카메라는 2D 표시(lookSpace.project)와 같은 화면 자리에 그린다', () => {
  const { aimWorldCamera } = require('../modelUtils');
  const { project } = require('../../game/lookSpace');
  const W = 844;
  const H = 390;
  const cam = new THREE.PerspectiveCamera();
  for (const forward of [
    [0, 1, 0],
    [0.6, 0.7, 0.2],
    [-0.3, -0.9, -0.15],
  ]) {
    const n = Math.hypot(...forward);
    const f = forward.map((v) => v / n);
    aimWorldCamera(cam, f, 60, W, H);
    cam.updateMatrixWorld(true);
    for (const pt of [
      [f[0] * 4 + 0.6, f[1] * 4 - 0.3, f[2] * 4 + 0.4],
      [f[0] * 5 - 0.9, f[1] * 5 + 0.5, f[2] * 5 - 0.2],
    ]) {
      const ndc = new THREE.Vector3(...pt).project(cam);
      const p = project(pt, f, W, H, 60);
      expect(((ndc.x + 1) / 2) * W).toBeCloseTo(p.x, 3);
      expect(((1 - ndc.y) / 2) * H).toBeCloseTo(p.y, 3);
    }
  }
});
