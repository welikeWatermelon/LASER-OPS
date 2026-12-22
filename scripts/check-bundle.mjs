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
    const bundle = readFileSync(join(dir, file), 'utf8');
    return { problems: [...problemsIn(bundle), ...(dev ? gfxChainProblems(bundle) : [])], mode: dev ? '개발' : '배포' };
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

/**
 * 개발 번들에서 3D(src/gfx/Battle3D.tsx)를 처음 부를 때 새로 불러오는 모듈 중 react-native-reanimated·worklets가 있으면 문제.
 * expo-gl이 reanimated를 부르면 worklets 초기화가 같이 돌아 iPhone(Expo Go)에서 3D가 실패했다 (metro.config.js 참고)
 */
function gfxChainProblems(bundle) {
  // Metro 개발 번들 모듈 끝: }, 모듈번호, [의존 모듈 번호], "경로");
  const mods = new Map();
  for (const m of bundle.matchAll(/\},\s*(\d+),\s*\[([^\]]*)\],\s*"([^"]+)"\);\n/g)) {
    mods.set(Number(m[1]), { deps: m[2].trim() ? m[2].split(',').map(Number) : [], name: m[3] });
  }
  const battle = [...mods].find(([, m]) => m.name.endsWith('src/gfx/Battle3D.tsx'));
  if (!battle) return ['개발 번들에서 src/gfx/Battle3D.tsx 모듈을 찾지 못했어요 (검사 방법을 고쳐야 해요)'];
  const entries = [...bundle.matchAll(/__r\((\d+)\)/g)].map((m) => Number(m[1]));
  const reach = (roots, block) => {
    const seen = new Set();
    const stack = [...roots];
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id) || id === block || !mods.has(id)) continue;
      seen.add(id);
      stack.push(...mods.get(id).deps);
    }
    return seen;
  };
  const base = reach(entries, battle[0]);
  const added = [...reach([battle[0]], -1)].filter((id) => !base.has(id)).map((id) => mods.get(id).name);
  const bad = added.filter((n) => /react-native-(reanimated|worklets)/.test(n));
  return bad.length ? [`3D를 불러올 때 reanimated·worklets가 같이 불러와져요 (${bad.length}개, 예: ${bad[0]}). metro.config.js의 expo-gl 연결을 확인하세요`] : [];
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
