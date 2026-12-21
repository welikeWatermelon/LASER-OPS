import type { GameConfig } from '../../game/gameConfig';
import type { FetchConfigResult } from '../../net/configClient';
import { CONFIG_STORAGE_KEY, type KeyValueStorage, resolveGameConfig } from '../gameConfigStore';

const config = (version: number): GameConfig => ({
  version,
  weapons: [{ code: 'BASIC', name: '기본', damage: 100, rpm: 300, magazineSize: 30, reloadMs: 1500 }],
  enemies: [{ code: 'DUMMY', name: '연습용 적', hp: 100, radiusM: 0.3 }],
  stages: [],
});
const DEFAULTS = config(0);

function memoryStorage(initial?: unknown): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  if (initial !== undefined) {
    data.set(CONFIG_STORAGE_KEY, typeof initial === 'string' ? initial : JSON.stringify(initial));
  }
  return {
    data,
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => {
      data.set(key, value);
    },
  };
}

const remote = (result: FetchConfigResult) => jest.fn(async (_etag: string | null) => result);

describe('게임 설정 고르기 (서버 → 저장본 → 기본값)', () => {
  test('서버에서 받으면 저장하고 쓴다', async () => {
    const storage = memoryStorage();
    const resolved = await resolveGameConfig({
      storage,
      defaults: DEFAULTS,
      fetchRemote: remote({ kind: 'updated', config: config(2), etag: '"2"' }),
    });

    expect(resolved).toEqual({ config: config(2), source: 'server' });
    expect(JSON.parse(storage.data.get(CONFIG_STORAGE_KEY)!)).toEqual({ config: config(2), etag: '"2"' });
  });

  test('저장본 ETag로 물어보고, 304면 저장본을 쓴다', async () => {
    const storage = memoryStorage({ config: config(1), etag: '"1"' });
    const fetchRemote = remote({ kind: 'not-modified' });

    const resolved = await resolveGameConfig({ storage, defaults: DEFAULTS, fetchRemote });

    expect(fetchRemote).toHaveBeenCalledWith('"1"');
    expect(resolved).toEqual({ config: config(1), source: 'cache' });
  });

  test('오프라인이면 저장본을 쓰고 이유를 남긴다', async () => {
    const storage = memoryStorage({ config: config(1), etag: '"1"' });
    const resolved = await resolveGameConfig({
      storage,
      defaults: DEFAULTS,
      fetchRemote: remote({ kind: 'failed', reason: '3000ms 안에 응답 없음' }),
    });

    expect(resolved).toEqual({ config: config(1), source: 'cache', fetchError: '3000ms 안에 응답 없음' });
  });

  test('저장본도 없이 오프라인이면 기본값', async () => {
    const fetchRemote = remote({ kind: 'failed', reason: 'HTTP 503' });
    const resolved = await resolveGameConfig({ storage: memoryStorage(), defaults: DEFAULTS, fetchRemote });

    expect(fetchRemote).toHaveBeenCalledWith(null);
    expect(resolved).toEqual({ config: DEFAULTS, source: 'default', fetchError: 'HTTP 503' });
  });

  test.each([
    ['JSON이 아님', '{깨짐'],
    ['모양이 이상함', { config: { ...config(1), weapons: [] }, etag: '"1"' }],
    ['config 없음', { etag: '"1"' }],
  ])('저장본이 깨졌으면(%s) 없는 것으로 치고 ETag도 보내지 않는다', async (_, broken) => {
    const fetchRemote = remote({ kind: 'failed', reason: 'offline' });
    const resolved = await resolveGameConfig({ storage: memoryStorage(broken), defaults: DEFAULTS, fetchRemote });

    expect(fetchRemote).toHaveBeenCalledWith(null);
    expect(resolved.source).toBe('default');
  });

  test('서버 주소가 없으면 서버를 건너뛰고 저장본을 쓴다', async () => {
    const storage = memoryStorage({ config: config(1), etag: '"1"' });
    const resolved = await resolveGameConfig({ storage, defaults: DEFAULTS, fetchRemote: null });

    expect(resolved.config).toEqual(config(1));
    expect(resolved.source).toBe('cache');
  });

  test('ETag 없이 받은 설정은 etag null로 저장하고, 다음 실행엔 If-None-Match 없이 물어본다', async () => {
    const storage = memoryStorage();
    await resolveGameConfig({
      storage,
      defaults: DEFAULTS,
      fetchRemote: remote({ kind: 'updated', config: config(2), etag: null }),
    });
    const next = remote({ kind: 'not-modified' });
    const resolved = await resolveGameConfig({ storage, defaults: DEFAULTS, fetchRemote: next });

    expect(next).toHaveBeenCalledWith(null);
    expect(resolved).toEqual({ config: config(2), source: 'cache' });
  });

  test('저장본이 없는데 304가 오면 기본값', async () => {
    const resolved = await resolveGameConfig({
      storage: memoryStorage(),
      defaults: DEFAULTS,
      fetchRemote: remote({ kind: 'not-modified' }),
    });
    expect(resolved).toEqual({ config: DEFAULTS, source: 'default' });
  });

  test('저장본이 version 0이면(서버가 줄 수 없는 값) 버린다', async () => {
    const resolved = await resolveGameConfig({
      storage: memoryStorage({ config: config(0), etag: '"0"' }),
      defaults: DEFAULTS,
      fetchRemote: null,
    });
    expect(resolved.source).toBe('default');
  });

  test('저장소가 응답하지 않아도 로딩에 갇히지 않고 기본값으로 간다', async () => {
    jest.useFakeTimers();
    try {
      const storage: KeyValueStorage = {
        getItem: () => new Promise<string | null>(() => {}),
        setItem: async () => {},
      };
      const pending = resolveGameConfig({ storage, defaults: DEFAULTS, fetchRemote: null });
      await jest.advanceTimersByTimeAsync(2000);
      expect((await pending).source).toBe('default');
    } finally {
      jest.useRealTimers();
    }
  });

  test('저장에 실패해도 받은 설정은 쓴다', async () => {
    const storage: KeyValueStorage = {
      getItem: async () => null,
      setItem: async () => {
        throw new Error('disk full');
      },
    };
    const resolved = await resolveGameConfig({
      storage,
      defaults: DEFAULTS,
      fetchRemote: remote({ kind: 'updated', config: config(2), etag: '"2"' }),
    });

    expect(resolved).toEqual({ config: config(2), source: 'server' });
  });
});

describe('pickReloaded (다시 받은 설정을 쓸지)', () => {
  const { pickReloaded } = require('../gameConfigStore');
  const v = (version: number) => ({ version, weapons: [], enemies: [], stages: [] });
  it('서버에서 받았으면 쓰고, 실패·304면 지금 것을 그대로 (같은 객체)', () => {
    const current = { config: v(1), source: 'cache', fetchError: 'timeout' };
    const fromServer = { config: v(2), source: 'server' };
    expect(pickReloaded(current, fromServer)).toBe(fromServer);
    const same = { config: v(1), source: 'cache', fetchError: 'timeout' };
    expect(pickReloaded(current, same)).toBe(current);
    expect(pickReloaded(current, { config: v(1), source: 'cache', fetchError: 'down' })).toEqual({ ...current, fetchError: 'down' });
  });
  it('기본값으로 시작했는데 저장본을 읽었으면 저장본', () => {
    const cached = { config: v(1), source: 'cache' };
    expect(pickReloaded({ config: v(0), source: 'default', fetchError: 'x' }, cached)).toBe(cached);
  });
});
