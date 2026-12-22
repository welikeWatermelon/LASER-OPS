// 전투 HUD 한글 글꼴(Noto Sans KR)에 남길 글자를 모은다.
// - HUD 코드의 문자열에 나오는 한글 (주석 제외)
// - 서버 게임 설정에서 HUD에 나오는 이름(적·스테이지·무기): assets/fonts/hud-extra.txt (설정이 바뀌면 여기에 더한다)
// 결과: assets/fonts/hud-hangul.txt. 글꼴 파일은 scripts/make-hud-font.sh가 이걸로 만든다.
// 빠진 글자는 기기가 시스템 글꼴로 대신 그린다 (깨지지 않음). 테스트(hudFont.test.js)가 HUD 코드와 목록이 맞는지 본다.
// CommonJS라 jest 테스트(scripts/__tests__/hudFont.test.js)에서 그대로 부른다
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const HUD_FILES = ['src/features/battle/BattleHudV2.tsx', 'src/features/battle/hudV2Parts.tsx'];

/** 주석을 뺀 코드에서 한글 글자 집합 */
function hangulInCode(text) {
  const code = text
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  return new Set(code.match(/[가-힣]/g) ?? []);
}

function collect() {
  const chars = new Set();
  for (const f of HUD_FILES) hangulInCode(readFileSync(join(root, f), 'utf8')).forEach((c) => chars.add(c));
  (readFileSync(join(root, 'assets/fonts/hud-extra.txt'), 'utf8').match(/[가-힣]/g) ?? []).forEach((c) => chars.add(c));
  return [...chars].sort().join('');
}

module.exports = { HUD_FILES, hangulInCode, collect };

if (require.main === module) {
  const out = collect();
  writeFileSync(join(root, 'assets/fonts/hud-hangul.txt'), out + '\n');
  console.log(`한글 ${out.length}자 → assets/fonts/hud-hangul.txt`);
}
