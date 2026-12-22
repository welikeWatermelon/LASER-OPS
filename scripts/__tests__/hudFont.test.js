const { readFileSync, statSync } = require('node:fs');
const { join } = require('node:path');

const { collect, hangulInCode } = require('../hud-font-chars');

const root = join(__dirname, '..', '..');

test('HUD 코드에 나오는 한글이 모두 HUD 글꼴 목록에 있다 (HUD 글자를 바꾸면 npm run make:hud-font)', () => {
  const listed = readFileSync(join(root, 'assets/fonts/hud-hangul.txt'), 'utf8').trim();
  expect(listed).toBe(collect());
});

test('주석의 한글은 세지 않는다', () => {
  expect([...hangulInCode("// 주석\n/* 블록 */\n{/* 화면 주석 */}\nconst a = '장전';")].sort()).toEqual(['장', '전']);
  // 문자열 안의 // 와 /* 는 주석이 아니다
  expect([...hangulInCode("const u = 'https://x.y/경로';")].sort()).toEqual(['경', '로']);
  expect([...hangulInCode("const a = '장전 // 중'; // 끝\nconst b = `/* 남은 */`;")].sort()).toEqual(['남', '은', '장', '전', '중']);
});

test('글꼴 파일은 굵기마다 64KB 아래 (원본 6MB에서 HUD 글자만)', () => {
  for (const w of ['600SemiBold', '700Bold']) {
    expect(statSync(join(root, `assets/fonts/NotoSansKR-HUD-${w}.ttf`)).size).toBeLessThan(64 * 1024);
  }
});

test('방향 글자(조준당함 · 오른쪽)도 글꼴에 있다', () => {
  const listed = readFileSync(join(root, 'assets/fonts/hud-hangul.txt'), 'utf8');
  for (const side of ['앞', '왼쪽', '오른쪽', '뒤']) for (const c of side) expect(listed).toContain(c);
});
