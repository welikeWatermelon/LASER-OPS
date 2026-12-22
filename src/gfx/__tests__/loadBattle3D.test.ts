import { loadSafely } from '../loadBattle3D';

/** React Native의 ErrorUtils 흉내 */
function fakeErrorUtils() {
  const original = jest.fn();
  let handler: (e: unknown, fatal?: boolean) => void = original;
  return {
    original,
    utils: { getGlobalHandler: () => handler, setGlobalHandler: (h: typeof handler) => (handler = h) },
    report: (e: unknown) => handler(e, true),
    current: () => handler,
  };
}

const usable = (m: { ok?: boolean }) => m.ok === true;
let warn: jest.SpyInstance;
beforeEach(() => (warn = jest.spyOn(console, 'warn').mockImplementation(() => {})));
afterEach(() => warn.mockRestore());

test('Metro처럼 에러를 던지지 않고 처리기로 보내고 undefined를 돌려줘도: null, 앱 처리기는 안 불림, 처리기는 되돌림', () => {
  const eu = fakeErrorUtils();
  const result = loadSafely(
    () => {
      eu.report(new TypeError('undefined is not a function'));
      return undefined;
    },
    usable,
    eu.utils,
  );
  expect(result).toBeNull();
  expect(eu.original).not.toHaveBeenCalled();
  expect(eu.current()).toBe(eu.original);
});

test('Node처럼 에러를 던져도 null', () => {
  const eu = fakeErrorUtils();
  expect(
    loadSafely(
      () => {
        throw new Error('x');
      },
      usable,
      eu.utils,
    ),
  ).toBeNull();
  expect(eu.current()).toBe(eu.original);
});

test('모듈 모양이 틀려도 null, 잘 불러오면 모듈', () => {
  const eu = fakeErrorUtils();
  expect(loadSafely(() => ({ ok: false }), usable, eu.utils)).toBeNull();
  expect(loadSafely(() => ({ ok: true }), usable, eu.utils)).toEqual({ ok: true });
  expect(loadSafely(() => ({ ok: true }), usable, undefined)).toEqual({ ok: true });
});

test('loadBattle3D: 실패하면 한 번만 시도하고 null', () => {
  jest.isolateModules(() => {
    jest.doMock('../Battle3D', () => {
      throw new TypeError('undefined is not a function');
    });
    const { loadBattle3D } = require('../loadBattle3D');
    expect(loadBattle3D()).toBeNull();
    expect(loadBattle3D()).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

test('실패하면 어느 함수에서 났는지 호출 경로를 경고에 남긴다', () => {
  const eu = fakeErrorUtils();
  function polyfills() {
    throw new TypeError('undefined is not a function');
  }
  loadSafely(() => polyfills() as undefined, usable, eu.utils);
  expect(warn.mock.calls[0][0]).toContain('TypeError: undefined is not a function');
  expect(warn.mock.calls[0][0]).toContain('polyfills');
});
