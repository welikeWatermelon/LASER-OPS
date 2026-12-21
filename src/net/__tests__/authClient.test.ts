import { createAuthApi } from '../authClient';

const user = { id: 'u-1', nickname: '게스트12345678', isGuest: true, createdAt: '2027-01-01T00:00:00Z' };
const tokens = {
  accessToken: 'a1',
  accessTokenExpiresAt: '2027-01-01T01:00:00Z',
  refreshToken: 'r1',
  refreshTokenExpiresAt: '2027-03-02T00:00:00Z',
};

function respond(status: number, json?: unknown) {
  return jest.fn(async (_url: string, _init?: RequestInit) => ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => {
      if (json === undefined) throw new SyntaxError('no body');
      return json;
    },
  })) as unknown as jest.Mock & typeof fetch;
}

describe('인증 API 클라이언트 (docs/contracts/auth.md)', () => {
  test('게스트 시작: POST /auth/guest, 201이면 계정과 토큰', async () => {
    const fetchFn = respond(201, { user, tokens });
    const result = await createAuthApi('http://pc:8080/', { fetchFn }).startGuest();

    expect(result).toEqual({ kind: 'ok', value: { user, tokens } });
    expect(fetchFn.mock.calls[0][0]).toBe('http://pc:8080/auth/guest');
    expect((fetchFn.mock.calls[0][1] as RequestInit).method).toBe('POST');
  });

  test('refresh: refreshToken을 JSON 본문으로 보낸다', async () => {
    const fetchFn = respond(200, { user, tokens });
    await createAuthApi('http://pc:8080', { fetchFn }).refresh('old-token');

    const init = fetchFn.mock.calls[0][1] as RequestInit;
    expect(fetchFn.mock.calls[0][0]).toBe('http://pc:8080/auth/refresh');
    expect(JSON.parse(init.body as string)).toEqual({ refreshToken: 'old-token' });
  });

  test('401이면 rejected와 에러 코드', async () => {
    const result = await createAuthApi('http://pc:8080', {
      fetchFn: respond(401, { code: 'INVALID_REFRESH_TOKEN', message: '다시 로그인해 주세요' }),
    }).refresh('x');
    expect(result).toEqual({ kind: 'rejected', status: 401, code: 'INVALID_REFRESH_TOKEN' });
  });

  test('본문 없는 4xx도 rejected (code는 null)', async () => {
    const result = await createAuthApi('http://pc:8080', { fetchFn: respond(401) }).me('a');
    expect(result).toEqual({ kind: 'rejected', status: 401, code: null });
  });

  test('5xx는 서버 문제라 unreachable (토큰을 버리면 안 되는 경우)', async () => {
    const result = await createAuthApi('http://pc:8080', { fetchFn: respond(503, {}) }).refresh('x');
    expect(result).toEqual({ kind: 'unreachable', reason: 'HTTP 503' });
  });

  test('응답 모양이 이상하면 unreachable', async () => {
    const result = await createAuthApi('http://pc:8080', {
      fetchFn: respond(201, { user, tokens: { ...tokens, refreshToken: '' } }),
    }).startGuest();
    expect(result.kind).toBe('unreachable');
  });

  test('/me는 Bearer 토큰을 붙인다', async () => {
    const fetchFn = respond(200, user);
    const result = await createAuthApi('http://pc:8080', { fetchFn }).me('access-1');

    expect(result).toEqual({ kind: 'ok', value: user });
    const headers = (fetchFn.mock.calls[0][1] as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer access-1');
  });

  test('네트워크 오류·타임아웃은 던지지 않고 unreachable', async () => {
    const offline = jest.fn(async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    expect((await createAuthApi('http://pc:8080', { fetchFn: offline }).startGuest()).kind).toBe('unreachable');

    const hanging = jest.fn(
      (_url: string, init?: RequestInit) =>
        new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')))),
    ) as unknown as typeof fetch;
    const result = await createAuthApi('http://pc:8080', { fetchFn: hanging, timeoutMs: 20 }).startGuest();
    expect(result).toEqual({ kind: 'unreachable', reason: '20ms 안에 응답 없음' });
  });
});
