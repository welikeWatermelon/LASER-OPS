// 자리 표시 3D 모델(GLB) 만들기. 구매 에셋이 오기 전까지 같은 이름·같은 애니메이션으로 앱이 돌게 한다.
// 실행: UCRT64 터미널, 앱 레포 폴더에서 `node scripts/make-placeholder-models.mjs`
// 결과: assets/models/weapon/pistol.glb, assets/models/enemy/<종류>/model.glb (dev/orders/002 ASSET-01 규칙)
// 에셋을 받으면 같은 경로에 덮어쓰면 된다. 노드·애니메이션 이름은 assets/models/budgets.json과 맞춘다.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Document, NodeIO } from '@gltf-transform/core';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'models');
const DEG = Math.PI / 180;

/** 오일러(x, y, z, 라디안, XYZ 순서) → 쿼터니언 [x, y, z, w] */
function quat(x = 0, y = 0, z = 0) {
  const [c1, c2, c3] = [Math.cos(x / 2), Math.cos(y / 2), Math.cos(z / 2)];
  const [s1, s2, s3] = [Math.sin(x / 2), Math.sin(y / 2), Math.sin(z / 2)];
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
}

function makeModel() {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('Scene');
  doc.getRoot().setDefaultScene(scene);
  const materials = new Map();

  const material = (name, rgb, metal = 0.6, rough = 0.5) => {
    if (!materials.has(name)) {
      materials.set(name, doc.createMaterial(name).setBaseColorFactor([...rgb, 1]).setMetallicFactor(metal).setRoughnessFactor(rough));
    }
    return materials.get(name);
  };

  /** 상자 메시 (가로 w, 높이 h, 깊이 d, 가운데 기준) */
  const box = (name, [w, h, d], mat) => {
    const [x, y, z] = [w / 2, h / 2, d / 2];
    const faces = [
      [[1, 0, 0], [[x, -y, -z], [x, y, -z], [x, y, z], [x, -y, z]]],
      [[-1, 0, 0], [[-x, -y, z], [-x, y, z], [-x, y, -z], [-x, -y, -z]]],
      [[0, 1, 0], [[-x, y, -z], [-x, y, z], [x, y, z], [x, y, -z]]],
      [[0, -1, 0], [[-x, -y, z], [-x, -y, -z], [x, -y, -z], [x, -y, z]]],
      [[0, 0, 1], [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]]],
      [[0, 0, -1], [[x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]]],
    ];
    const pos = [];
    const nrm = [];
    const idx = [];
    faces.forEach(([n, verts], f) => {
      verts.forEach((v) => {
        pos.push(...v);
        nrm.push(...n);
      });
      const b = f * 4;
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    const prim = doc
      .createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nrm)).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buffer))
      .setMaterial(mat);
    return doc.createMesh(name).addPrimitive(prim);
  };

  /** 노드 (mesh 있으면 상자) */
  const node = (name, { size, mat, t = [0, 0, 0], r = [0, 0, 0], parent } = {}) => {
    const n = doc.createNode(name).setTranslation(t).setRotation(quat(...r));
    if (size) n.setMesh(box(name, size, mat));
    if (parent) parent.addChild(n);
    else scene.addChild(n);
    return n;
  };

  /** 애니메이션: tracks = [[노드, 'translation'|'rotation', [[시각, 값], ...]]] (rotation 값은 오일러 도) */
  const animation = (name, tracks) => {
    const anim = doc.createAnimation(name);
    for (const [target, path, keys] of tracks) {
      const times = keys.map(([t]) => t);
      const values = keys.flatMap(([, v]) => (path === 'rotation' ? quat(v[0] * DEG, v[1] * DEG, v[2] * DEG) : v));
      const sampler = doc
        .createAnimationSampler()
        .setInput(doc.createAccessor().setType('SCALAR').setArray(new Float32Array(times)).setBuffer(buffer))
        .setOutput(doc.createAccessor().setType(path === 'rotation' ? 'VEC4' : 'VEC3').setArray(new Float32Array(values)).setBuffer(buffer))
        .setInterpolation('LINEAR');
      anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(target).setTargetPath(path).setSampler(sampler));
    }
    return anim;
  };

  return { doc, node, animation, material };
}

async function write(doc, rel) {
  const path = join(ROOT, rel);
  mkdirSync(dirname(path), { recursive: true });
  await new NodeIO().write(path, doc);
  console.log('  ', rel);
}

/**
 * 1인칭 권총 + 장갑 낀 두 손. 카메라(원점)가 -Z를 보는 기준으로 화면 오른쪽 아래에 둔다.
 * 애니메이션: Idle, Fire, FireEmpty, Reload, ReloadEmpty, AimIn, AimOut (dev/orders/002)
 */
async function pistol() {
  const { doc, node, animation, material } = makeModel();
  const metal = material('Gunmetal', [0.18, 0.19, 0.2]);
  const glove = material('Glove', [0.15, 0.15, 0.16], 0.1, 0.8);
  const sight = material('NightSight', [0.72, 1, 0.69], 0, 0.3);
  const HIP = [0.11, -0.13, -0.34];
  const AIM = [0, -0.085, -0.3];
  const root = node('Viewmodel', { t: HIP });
  const gun = node('Gun', { parent: root });
  node('Frame', { size: [0.032, 0.03, 0.17], mat: metal, t: [0, 0, -0.03], parent: gun });
  const slide = node('Slide', { size: [0.03, 0.028, 0.18], mat: metal, t: [0, 0.028, -0.035], parent: gun });
  node('FrontSight', { size: [0.005, 0.008, 0.005], mat: sight, t: [0, 0.018, -0.085], parent: slide });
  node('RearSight', { size: [0.02, 0.008, 0.006], mat: sight, t: [0, 0.018, 0.05], parent: slide });
  node('Grip', { size: [0.03, 0.1, 0.045], mat: metal, t: [0, -0.06, 0.03], r: [-12 * DEG, 0, 0], parent: gun });
  const mag = node('Magazine', { size: [0.024, 0.08, 0.035], mat: metal, t: [0, -0.07, 0.032], parent: gun });
  node('RightHand', { size: [0.06, 0.07, 0.08], mat: glove, t: [0.01, -0.07, 0.05], parent: gun });
  node('LeftHand', { size: [0.055, 0.06, 0.075], mat: glove, t: [-0.035, -0.075, 0.04], r: [0, 0, 18 * DEG], parent: gun });
  node('RightArm', { size: [0.07, 0.07, 0.3], mat: glove, t: [0.04, -0.11, 0.22], parent: root });
  node('LeftArm', { size: [0.07, 0.07, 0.3], mat: glove, t: [-0.09, -0.11, 0.22], r: [0, 20 * DEG, 0], parent: root });

  const slideHome = [0, 0.028, -0.035];
  const slideBack = [0, 0.028, -0.01];
  const magHome = [0, -0.07, 0.032];
  const magOut = [0, -0.2, 0.032];
  animation('Idle', [
    [root, 'translation', [[0, HIP], [1, [HIP[0], HIP[1] - 0.003, HIP[2]]], [2, HIP]]],
    [gun, 'rotation', [[0, [0, 0, 0]], [2, [0, 0, 0]]]],
  ]);
  const kick = (empty) => [
    [gun, 'rotation', [[0, [0, 0, 0]], [0.04, [9, 0, 0]], [empty ? 0.2 : 0.15, [0, 0, 0]]]],
    [gun, 'translation', [[0, [0, 0, 0]], [0.04, [0, 0, 0.025]], [empty ? 0.2 : 0.15, [0, 0, 0]]]],
    [slide, 'translation', empty ? [[0, slideHome], [0.03, slideBack], [0.2, slideBack]] : [[0, slideHome], [0.03, slideBack], [0.09, slideHome], [0.15, slideHome]]],
  ];
  animation('Fire', kick(false));
  animation('FireEmpty', kick(true));
  const reload = (empty) => {
    const end = empty ? 2.1 : 1.6;
    const tracks = [
      [gun, 'rotation', [[0, [0, 0, 0]], [0.25, [-10, 0, 24]], [end - 0.3, [-10, 0, 24]], [end, [0, 0, 0]]]],
      [gun, 'translation', [[0, [0, 0, 0]], [0.25, [0, -0.04, 0]], [end - 0.3, [0, -0.04, 0]], [end, [0, 0, 0]]]],
      [mag, 'translation', [[0, magHome], [0.3, magHome], [0.55, magOut], [end - 0.75, magOut], [end - 0.45, magHome], [end, magHome]]],
    ];
    // 빈 탄창이면 마지막에 슬라이드를 당겼다 놓는다
    tracks.push([slide, 'translation', empty ? [[0, slideBack], [end - 0.35, slideBack], [end - 0.2, slideHome], [end, slideHome]] : [[0, slideHome], [end, slideHome]]]);
    return tracks;
  };
  animation('Reload', reload(false));
  animation('ReloadEmpty', reload(true));
  animation('AimIn', [[root, 'translation', [[0, HIP], [0.2, AIM]]]]);
  animation('AimOut', [[root, 'translation', [[0, AIM], [0.2, HIP]]]]);
  await write(doc, 'weapon/pistol.glb');
}

/** 정찰 = FPV 자폭 드론. 프로펠러 4개는 코드로 돌린다 (Propeller_1~4) */
async function drone() {
  const { doc, node, material } = makeModel();
  const body = material('Body', [0.22, 0.23, 0.24]);
  const prop = material('Prop', [0.08, 0.08, 0.09]);
  const eye = material('Sensor', [1, 0.23, 0.19], 0, 0.2);
  const root = node('Drone', { t: [0, 0.15, 0] });
  node('Body', { size: [0.18, 0.06, 0.24], mat: body, parent: root });
  node('Camera', { size: [0.05, 0.04, 0.03], mat: eye, t: [0, 0, -0.13], parent: root });
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz], i) => {
    node(`Arm_${i + 1}`, { size: [0.2, 0.015, 0.02], mat: body, t: [sx * 0.12, 0, sz * 0.12], r: [0, sx * sz * 45 * DEG, 0], parent: root });
    node(`Propeller_${i + 1}`, { size: [0.16, 0.005, 0.02], mat: prop, t: [sx * 0.2, 0.025, sz * 0.2], parent: root });
  });
  await write(doc, 'enemy/drone/model.glb');
}

/** 저격 = 센트리 건. 포탑(Turret)을 코드로 플레이어 쪽으로 돌린다 */
async function sentry() {
  const { doc, node, material } = makeModel();
  const metal = material('Metal', [0.23, 0.24, 0.25]);
  const eye = material('Sensor', [1, 0.23, 0.19], 0, 0.2);
  const base = node('Base');
  [0, 120, 240].forEach((a, i) => node(`Leg_${i + 1}`, { size: [0.04, 0.5, 0.04], mat: metal, t: [Math.sin(a * DEG) * 0.18, 0.22, Math.cos(a * DEG) * 0.18], r: [Math.cos(a * DEG) * 18 * DEG, 0, -Math.sin(a * DEG) * 18 * DEG], parent: base }));
  const turret = node('Turret', { t: [0, 0.55, 0], parent: base });
  node('Housing', { size: [0.3, 0.2, 0.36], mat: metal, parent: turret });
  node('Barrel', { size: [0.05, 0.05, 0.4], mat: metal, t: [0.06, 0, -0.36], parent: turret });
  node('Lens', { size: [0.05, 0.05, 0.02], mat: eye, t: [-0.07, 0.02, -0.19], parent: turret });
  await write(doc, 'enemy/sentry/model.glb');
}

/** 돌격 = 4족 로봇견. Run, Attack, Hit, Death */
async function dog() {
  const { doc, node, animation, material } = makeModel();
  const metal = material('Metal', [0.23, 0.24, 0.25]);
  const dark = material('Dark', [0.16, 0.17, 0.18]);
  const eye = material('Sensor', [1, 0.23, 0.19], 0, 0.2);
  const root = node('Dog', { t: [0, 0.42, 0] });
  node('Torso', { size: [0.26, 0.16, 0.6], mat: metal, parent: root });
  const head = node('Head', { size: [0.18, 0.13, 0.2], mat: dark, t: [0, 0.06, -0.38], parent: root });
  node('Eye', { size: [0.1, 0.03, 0.02], mat: eye, t: [0, 0.02, -0.11], parent: head });
  const legs = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => node(`Leg_${i + 1}`, { size: [0.06, 0.36, 0.06], mat: dark, t: [sx * 0.13, -0.24, sz * 0.22], parent: root }));
  const swing = (phase) => [[0, [phase ? 25 : -25, 0, 0]], [0.2, [phase ? -25 : 25, 0, 0]], [0.4, [phase ? 25 : -25, 0, 0]]];
  animation('Run', legs.map((leg, i) => [leg, 'rotation', swing(i === 0 || i === 3)]).concat([[root, 'translation', [[0, [0, 0.42, 0]], [0.1, [0, 0.46, 0]], [0.2, [0, 0.42, 0]], [0.3, [0, 0.46, 0]], [0.4, [0, 0.42, 0]]]]]));
  animation('Attack', [
    [root, 'translation', [[0, [0, 0.42, 0]], [0.25, [0, 0.42, 0.1]], [0.45, [0, 0.55, -0.35]], [0.8, [0, 0.42, 0]]]],
    [head, 'rotation', [[0, [0, 0, 0]], [0.45, [-20, 0, 0]], [0.8, [0, 0, 0]]]],
  ]);
  animation('Hit', [[root, 'rotation', [[0, [0, 0, 0]], [0.08, [-10, 0, 8]], [0.3, [0, 0, 0]]]]]);
  animation('Death', [
    [root, 'rotation', [[0, [0, 0, 0]], [0.6, [0, 0, 90]]]],
    [root, 'translation', [[0, [0, 0.42, 0]], [0.6, [0, 0.15, 0]]]],
  ]);
  await write(doc, 'enemy/dog/model.glb');
}

/** 중장갑 = 소형 궤도 무인 전차. 궤도(Track_L/R)는 코드로 스크롤, 장갑판 4장(ArmorPlate_1~4)은 HP 25%마다 하나씩 떨어진다 */
async function tank() {
  const { doc, node, material } = makeModel();
  const metal = material('Metal', [0.25, 0.26, 0.24]);
  const dark = material('Track', [0.1, 0.1, 0.1], 0.2, 0.9);
  const plate = material('Armor', [0.32, 0.33, 0.3]);
  const eye = material('Sensor', [1, 0.23, 0.19], 0, 0.2);
  const root = node('Tank');
  node('Track_L', { size: [0.18, 0.22, 1.1], mat: dark, t: [-0.36, 0.11, 0], parent: root });
  node('Track_R', { size: [0.18, 0.22, 1.1], mat: dark, t: [0.36, 0.11, 0], parent: root });
  const hull = node('Hull', { size: [0.56, 0.24, 0.95], mat: metal, t: [0, 0.3, 0], parent: root });
  const turret = node('Turret', { size: [0.36, 0.18, 0.42], mat: metal, t: [0, 0.21, 0.05], parent: hull });
  node('Gun', { size: [0.06, 0.06, 0.45], mat: metal, t: [0, 0.02, -0.42], parent: turret });
  node('Sensor', { size: [0.08, 0.04, 0.02], mat: eye, t: [0.1, 0.05, -0.22], parent: turret });
  node('ArmorPlate_1', { size: [0.5, 0.2, 0.03], mat: plate, t: [0, 0, -0.5], parent: hull });
  node('ArmorPlate_2', { size: [0.03, 0.2, 0.8], mat: plate, t: [-0.3, 0, 0], parent: hull });
  node('ArmorPlate_3', { size: [0.03, 0.2, 0.8], mat: plate, t: [0.3, 0, 0], parent: hull });
  node('ArmorPlate_4', { size: [0.4, 0.03, 0.36], mat: plate, t: [0, 0.11, 0.05], parent: turret });
  await write(doc, 'enemy/tank/model.glb');
}

/** 보스 = 2족 중장갑 메크. Idle, Walk, Attack, Hit, Death */
async function mech() {
  const { doc, node, animation, material } = makeModel();
  const metal = material('Metal', [0.23, 0.24, 0.25]);
  const dark = material('Dark', [0.15, 0.16, 0.17]);
  const eye = material('Sensor', [1, 0.23, 0.19], 0, 0.2);
  const core = material('Core', [1, 0.77, 0], 0, 0.3);
  const root = node('Mech', { t: [0, 1.1, 0] });
  const torso = node('Torso', { size: [0.9, 0.75, 0.6], mat: metal, t: [0, 0.35, 0], parent: root });
  node('Core', { size: [0.18, 0.18, 0.05], mat: core, t: [0, -0.05, -0.32], parent: torso });
  const head = node('Head', { size: [0.42, 0.26, 0.4], mat: dark, t: [0, 0.5, -0.05], parent: torso });
  node('Visor', { size: [0.24, 0.06, 0.02], mat: eye, t: [0, 0.02, -0.21], parent: head });
  const armL = node('Arm_L', { size: [0.22, 0.22, 0.7], mat: dark, t: [-0.6, 0.05, -0.15], parent: torso });
  const armR = node('Arm_R', { size: [0.22, 0.22, 0.7], mat: dark, t: [0.6, 0.05, -0.15], parent: torso });
  const legL = node('Leg_L', { size: [0.24, 1.1, 0.3], mat: dark, t: [-0.25, -0.55, 0], parent: root });
  const legR = node('Leg_R', { size: [0.24, 1.1, 0.3], mat: dark, t: [0.25, -0.55, 0], parent: root });
  animation('Idle', [[root, 'translation', [[0, [0, 1.1, 0]], [1, [0, 1.08, 0]], [2, [0, 1.1, 0]]]]]);
  animation('Walk', [
    [legL, 'rotation', [[0, [20, 0, 0]], [0.6, [-20, 0, 0]], [1.2, [20, 0, 0]]]],
    [legR, 'rotation', [[0, [-20, 0, 0]], [0.6, [20, 0, 0]], [1.2, [-20, 0, 0]]]],
    [root, 'translation', [[0, [0, 1.1, 0]], [0.3, [0, 1.05, 0]], [0.6, [0, 1.1, 0]], [0.9, [0, 1.05, 0]], [1.2, [0, 1.1, 0]]]],
  ]);
  animation('Attack', [
    [armL, 'rotation', [[0, [0, 0, 0]], [0.3, [-15, 0, 0]], [0.5, [5, 0, 0]], [1, [0, 0, 0]]]],
    [armR, 'rotation', [[0, [0, 0, 0]], [0.3, [-15, 0, 0]], [0.5, [5, 0, 0]], [1, [0, 0, 0]]]],
    [torso, 'rotation', [[0, [0, 0, 0]], [0.5, [6, 0, 0]], [1, [0, 0, 0]]]],
  ]);
  animation('Hit', [[torso, 'rotation', [[0, [0, 0, 0]], [0.08, [-6, 0, 5]], [0.35, [0, 0, 0]]]]]);
  animation('Death', [
    [root, 'rotation', [[0, [0, 0, 0]], [1.2, [-80, 0, 0]]]],
    [root, 'translation', [[0, [0, 1.1, 0]], [1.2, [0, 0.35, 0.6]]]],
  ]);
  await write(doc, 'enemy/mech/model.glb');
}

console.log('자리 표시 모델 쓰는 중 →', ROOT);
await pistol();
await drone();
await sentry();
await dog();
await tank();
await mech();
