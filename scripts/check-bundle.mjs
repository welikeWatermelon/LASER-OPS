// 앱 번들(iOS, 바이트코드 전)을 만들어서 iPhone(Hermes)에서 멈출 코드가 들어갔는지 본다.
// 테스트(jest)는 Node에서 돌아서 Node 전용 함수(process.emitWarning 등)가 있으면 그냥 지나간다.
// 실제로 three 0.188의 CJS 파일이 들어가 전투 화면이 열리지 않은 적이 있다 (2026-12-22).
// 실행: npm run check:bundle  (레포 루트, 1~2분)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** 번들을 만들어 문제 목록을 돌려준다. dev: Expo Go가 쓰는 개발 번들 (라이브러리가 개발용·배포용 파일을 따로 두기도 해서 둘 다 본다) */
function check(dev) {
  const out = mkdtempSync(join(tmpdir(), 'laserops-bundle-'));
  try {
    const args = ['expo', 'export', '--platform', 'ios', '--no-bytecode', '--output-dir', out, ...(dev ? ['--dev'] : [])];
    execFileSync('npx', args, { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, EXPO_OFFLINE: '1', EXPO_NO_TELEMETRY: '1' } });
    const dir = join(out, '_expo/static/js/ios');
    const file = readdirSync(dir).find((f) => f.endsWith('.js'));
    if (!file) throw new Error('번들 파일을 찾지 못했어요');
    return { problems: problemsIn(readFileSync(join(dir, file), 'utf8')), mode: dev ? '개발' : '배포' };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

function problemsIn(bundle) {
  const problems = [];
  // three의 CJS 파일 (metro.config.js가 ESM으로 돌려야 한다)
  if (bundle.includes('THREE_CJS_DEPRECATED')) problems.push('three의 CJS 파일(build/three.cjs)이 들어갔어요. metro.config.js의 three 연결을 확인하세요');
  // 확인 없이 부르는 Node 전용 함수 (typeof 확인 뒤에 부르는 건 괜찮다)
  for (const fn of ['process.emitWarning', 'process.binding', 'process.cwd']) {
    let at = bundle.indexOf(`${fn}(`);
    while (at !== -1) {
      const before = bundle.slice(Math.max(0, at - 120), at);
      // 그 함수 자체를 typeof로 확인한 뒤에 부르는 것만 괜찮다 (typeof process만으로는 부족)
      if (!before.includes(`typeof ${fn}`)) {
        problems.push(`확인 없이 부르는 ${fn}(): …${bundle.slice(Math.max(0, at - 60), at + 40)}…`);
        break;
      }
      at = bundle.indexOf(`${fn}(`, at + 1);
    }
  }
  return problems;
}

let failed = false;
for (const dev of [false, true]) {
  const { problems, mode } = check(dev);
  if (problems.length) {
    failed = true;
    console.error(`${mode} 번들 검사 실패:\n- ` + problems.join('\n- '));
  } else console.log(`${mode} 번들 검사 통과`);
}
if (failed) process.exit(1);
