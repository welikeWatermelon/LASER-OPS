import { fetchGameConfig } from '../configClient';

const body = {
  version: 2,
  publishedAt: '2026-12-21T00:00:00Z',
  weapons: [{ code: 'BASIC', name: '기본', damage: 100, rpm: 300, magazineSize: 30, reloadMs: 1500 }],
  enemies: [{ code: 'DUMMY', name: '연습용 적', hp: 100, radiusM: 0.3 }],
  stages: [],
};

function respond(status: number, json?: unknown, headers: Record<string, string> = {}) {
  return jest.fn(async (_url: string, _init?: RequestInit) => ({
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name: string) => headers[name] ?? null },
    json: async () => json,
  })) as unknown as jest.Mock & typeof fetch;
}

describe('GET /config/game', () => {
  test('200이면 설정과 ETag를 돌려준다', async () => {
    const fetchFn = respond(200, body, { ETag: '"2"' });
    const result = await fetchGameConfig('http://pc:8080/', { fetchFn });

    expect(result).toEqual({
      kind: 'updated',
      etag: '"2"',
      config: { version: 2, weapons: body.weapons, enemies: body.enemies, stages: [] },
    });
    expect(fetchFn.mock.calls[0][0]).toBe('http://pc:8080/config/game');
  });

  test('저장본 ETag를 If-None-Match로 보내고, 304면 not-modified', async () => {
    const fetchFn = respond(304);
    const result = await fetchGameConfig('http://pc:8080', { etag: '"2"', fetchFn });

    expect(result).toEqual({ kind: 'not-modified' });
    const init = fetchFn.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>)['If-None-Match']).toBe('"2"');
  });

  test('ETag가 없으면 If-None-Match를 보내지 않는다', async () => {
    const fetchFn = respond(200, body);
    await fetchGameConfig('http://pc:8080', { fetchFn });
    const init = fetchFn.mock.calls[0][1] as RequestInit;
    expect(init.headers).not.toHaveProperty('If-None-Match');
  });

  test('5xx면 failed', async () => {
    expect(await fetchGameConfig('http://pc:8080', { fetchFn: respond(503, { code: 'CONFIG_UNAVAILABLE' }) })).toEqual({
      kind: 'failed',
      reason: 'HTTP 503',
    });
  });

  test('200이어도 모양이 이상하면 failed', async () => {
    const result = await fetchGameConfig('http://pc:8080', { fetchFn: respond(200, { ...body, weapons: [] }) });
    expect(result.kind).toBe('failed');
  });

  test('서버가 version 0을 주면 기본값과 헷갈리므로 failed', async () => {
    const result = await fetchGameConfig('http://pc:8080', { fetchFn: respond(200, { ...body, version: 0 }) });
    expect(result.kind).toBe('failed');
  });

  test('200인데 본문이 JSON이 아니면(와이파이 로그인 페이지 등) failed', async () => {
    const fetchFn = jest.fn(async () => ({
      status: 200,
      ok: true,
      headers: { get: () => null },
      json: async () => {
        throw new SyntaxError('JSON Parse error: Unexpected character: <');
      },
    })) as unknown as typeof fetch;
    const result = await fetchGameConfig('http://pc:8080', { fetchFn });
    expect(result.kind).toBe('failed');
  });

  test('ETag 헤더가 없으면 etag는 null', async () => {
    const result = await fetchGameConfig('http://pc:8080', { fetchFn: respond(200, body) });
    expect(result).toMatchObject({ kind: 'updated', etag: null });
  });

  test('네트워크 오류면 던지지 않고 failed', async () => {
    const fetchFn = jest.fn(async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    const result = await fetchGameConfig('http://pc:8080', { fetchFn });
    expect(result).toEqual({ kind: 'failed', reason: 'TypeError: Network request failed' });
  });

  test('시간 안에 응답이 없으면 끊고 failed', async () => {
    // abort 신호를 받으면 실제 fetch처럼 거절한다
    const fetchFn = jest.fn(
      (_url: string, init?: RequestInit) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
        }),
    ) as unknown as typeof fetch;

    const result = await fetchGameConfig('http://pc:8080', { fetchFn, timeoutMs: 20 });
    expect(result).toEqual({ kind: 'failed', reason: '20ms 안에 응답 없음' });
  });
});
