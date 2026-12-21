// 3D 에셋 검사 (dev/orders/002 ASSET-01). CI에서 돌고, 예산을 넘거나 이름이 빠지면 실패한다.
// 실행: UCRT64 터미널, 앱 레포 폴더에서 `npm run check:models`
// 인자: [모델 폴더] (기본 assets/models). 예산·이름 규칙은 그 폴더의 budgets.json
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { NodeIO } from '@gltf-transform/core';

const root = process.argv[2] ?? join(process.cwd(), 'assets', 'models');
const budgets = JSON.parse(readFileSync(join(root, 'budgets.json'), 'utf8'));
const io = new NodeIO();

const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));

/** 이미지 가로·세로 (PNG IHDR, JPEG SOF). 모르는 형식이면 null */
function imageSize(bytes) {
  if (!bytes || bytes.length < 24) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return [v.getUint32(16), v.getUint32(20)];
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return [(bytes[i + 7] << 8) | bytes[i + 8], (bytes[i + 5] << 8) | bytes[i + 6]];
      }
      i += 2 + len;
    }
  }
  return null;
}

/** 삼각형 수 (인덱스가 없으면 정점 수 / 3, TRIANGLES 모드만) */
function triangles(doc) {
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue;
      const idx = prim.getIndices();
      n += Math.floor((idx ? idx.getCount() : prim.getAttribute('POSITION')?.getCount() ?? 0) / 3);
    }
  }
  return n;
}

const problems = [];
const report = [];
const files = walk(root).filter((f) => f.toLowerCase().endsWith('.glb') || f.toLowerCase().endsWith('.gltf'));
const listed = Object.keys(budgets.models);

for (const file of files) {
  const rel = relative(root, file).split(sep).join('/');
  const rule = budgets.models[rel];
  if (!rule) {
    problems.push(`${rel}: budgets.json에 없는 모델 (폴더 규칙 weapon/, enemy/<종류>/model.glb)`);
    continue;
  }
  if (!rel.endsWith('.glb')) problems.push(`${rel}: GLB(glTF 2.0 바이너리)만 받는다`);
  const size = statSync(file).size;
  if (size > budgets.maxFileBytes) problems.push(`${rel}: 파일 ${(size / 1048576).toFixed(1)}MB > ${(budgets.maxFileBytes / 1048576).toFixed(0)}MB`);
  let doc;
  try {
    doc = await io.read(file);
  } catch (e) {
    problems.push(`${rel}: 읽을 수 없음 (${e.message})`);
    continue;
  }
  const tris = triangles(doc);
  if (tris > rule.maxTriangles) problems.push(`${rel}: 삼각형 ${tris} > ${rule.maxTriangles}`);
  for (const tex of doc.getRoot().listTextures()) {
    const s = imageSize(tex.getImage());
    if (!s) problems.push(`${rel}: 텍스처 ${tex.getName() || tex.getURI() || '(이름 없음)'} 크기를 알 수 없음 (PNG·JPEG만)`);
    else if (Math.max(...s) > rule.maxTextureSize) problems.push(`${rel}: 텍스처 ${s[0]}×${s[1]} > ${rule.maxTextureSize}`);
  }
  const anims = new Set(doc.getRoot().listAnimations().map((a) => a.getName()));
  const missingAnims = rule.animations.filter((a) => !anims.has(a));
  if (missingAnims.length) problems.push(`${rel}: 애니메이션 없음 ${missingAnims.join(', ')} (이름 그대로 내장)`);
  const nodes = new Set(doc.getRoot().listNodes().map((n) => n.getName()));
  const missingNodes = rule.nodes.filter((n) => !nodes.has(n));
  if (missingNodes.length) problems.push(`${rel}: 노드 없음 ${missingNodes.join(', ')} (코드가 움직이는 부품)`);
  report.push(`${rel}  삼각형 ${tris}/${rule.maxTriangles}  ${(size / 1024).toFixed(0)}KB  애니메이션 ${[...anims].join(',') || '-'}`);
}
for (const rel of listed) if (!files.some((f) => relative(root, f).split(sep).join('/') === rel)) problems.push(`${rel}: 파일 없음 (budgets.json에는 있음)`);

console.log(report.join('\n'));
if (problems.length) {
  console.error(`\n3D 에셋 검사 실패 ${problems.length}건:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('\n3D 에셋 검사 통과');
