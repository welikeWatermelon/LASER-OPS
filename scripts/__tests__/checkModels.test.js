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
});
