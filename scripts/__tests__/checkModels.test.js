// Node 스크립트 검사라 타입 검사 대상(tsconfig)에서 빠지게 .js로 둔다
const { execFileSync } = require('node:child_process');
const { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');

const repo = join(__dirname, '..', '..');
const models = join(repo, 'assets', 'models');

function check(dir) {
  try {
    const out = execFileSync('node', [join(repo, 'scripts', 'check-models.mjs'), dir], { encoding: 'utf8', stdio: 'pipe' });
    return { ok: true, out };
  } catch (e) {
    const err = e;
    return { ok: false, out: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
}

/** 지금 모델 폴더를 임시 폴더로 복사 */
function copyModels() {
  const dir = mkdtempSync(join(tmpdir(), 'models-'));
  const budgets = JSON.parse(readFileSync(join(models, 'budgets.json'), 'utf8'));
  writeFileSync(join(dir, 'budgets.json'), JSON.stringify(budgets));
  for (const rel of Object.keys(budgets.models)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    copyFileSync(join(models, rel), join(dir, rel));
  }
  return dir;
}

describe('3D 에셋 검사 (ASSET-01)', () => {
  test('자리 표시 모델은 통과한다', () => {
    expect(check(models).ok).toBe(true);
  });

  test('필수 애니메이션이 빠진 총이면 실패한다', () => {
    const dir = copyModels();
    copyFileSync(join(models, 'enemy', 'drone', 'model.glb'), join(dir, 'weapon', 'pistol.glb'));
    const r = check(dir);
    rmSync(dir, { recursive: true, force: true });
    expect(r.ok).toBe(false);
    expect(r.out).toContain('애니메이션 없음');
    expect(r.out).toContain('Reload');
  });

  test('예산을 넘거나, 목록에 없는 모델이 있거나, 파일이 빠지면 실패한다', () => {
    const dir = copyModels();
    const budgets = JSON.parse(readFileSync(join(dir, 'budgets.json'), 'utf8'));
    budgets.models['enemy/drone/model.glb'].maxTriangles = 10;
    budgets.maxFileBytes = 1000;
    writeFileSync(join(dir, 'budgets.json'), JSON.stringify(budgets));
    copyFileSync(join(models, 'enemy', 'drone', 'model.glb'), join(dir, 'enemy', 'extra.glb'));
    rmSync(join(dir, 'enemy', 'tank', 'model.glb'));
    const r = check(dir);
    rmSync(dir, { recursive: true, force: true });
    expect(r.ok).toBe(false);
    expect(r.out).toContain('삼각형 120 > 10');
    expect(r.out).toContain('MB >');
    expect(r.out).toContain('enemy/extra.glb: budgets.json에 없는 모델');
    expect(r.out).toContain('enemy/tank/model.glb: 파일 없음');
  });

  test('삼각형은 STRIP·FAN, 여러 노드가 같이 쓰는 메시, GPU 인스턴싱까지 센다', () => {
    const dir = mkdtempSync(join(tmpdir(), 'models-tri-'));
    writeFileSync(join(dir, 'budgets.json'), JSON.stringify({ maxFileBytes: 5242880, models: { 'enemy/drone/model.glb': { maxTriangles: 20, maxTextureSize: 1024, animations: [], nodes: [] } } }));
    mkdirSync(join(dir, 'enemy', 'drone'), { recursive: true });
    // 삼각형 띠(정점 10개 = 8개)를 두 노드가 같이 쓰고 + 삼각형 1개짜리를 5개 인스턴싱 = 8×2 + 5 = 21
    const make = `
      import { Document, NodeIO } from '@gltf-transform/core';
      import { ALL_EXTENSIONS, EXTMeshGPUInstancing } from '@gltf-transform/extensions';
      const doc = new Document();
      const buf = doc.createBuffer();
      const pos = (n) => doc.createAccessor().setType('VEC3').setArray(new Float32Array(n * 3).map((_, i) => i % 7)).setBuffer(buf);
      const strip = doc.createMesh().addPrimitive(doc.createPrimitive().setMode(5).setAttribute('POSITION', pos(10)));
      const tri = doc.createMesh().addPrimitive(doc.createPrimitive().setAttribute('POSITION', pos(3)));
      const ext = doc.createExtension(EXTMeshGPUInstancing);
      const t = doc.createAccessor().setType('VEC3').setArray(new Float32Array(15)).setBuffer(buf);
      const inst = ext.createInstancedMesh().setAttribute('TRANSLATION', t);
      const scene = doc.createScene();
      scene.addChild(doc.createNode('a').setMesh(strip));
      scene.addChild(doc.createNode('b').setMesh(strip));
      scene.addChild(doc.createNode('c').setMesh(tri).setExtension('EXT_mesh_gpu_instancing', inst));
      await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(${JSON.stringify(join(dir, 'enemy', 'drone', 'model.glb'))}, doc);
    `;
    execFileSync('node', ['--input-type=module', '-e', make], { cwd: repo });
    const r = check(dir);
    expect(r.ok).toBe(false);
    expect(r.out).toContain('삼각형 21 > 20');
    rmSync(dir, { recursive: true, force: true });
  });
});
