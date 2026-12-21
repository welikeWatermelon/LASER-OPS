import { type SecureStorage, SessionManager } from '../../store/sessionManager';
import type { AuthApi, AuthResponse } from '../authClient';
import { createAuthorizedRequest, requestJson } from '../http';
import { createRankingApi, parseMyRanking, parseRankingBoard } from '../rankingClient';

const board = {
  period: 'WEEKLY',
  periodStart: '2027-03-07T15:00:00Z',
  periodEnd: '2027-03-14T15:00:00Z',
  entries: [
    { rank: 1, nickname: '게스트1', weaponCode: 'BASIC', bestWave: 21, isMe: false },
    { rank: 2, nickname: '게스트2', weaponCode: 'BASIC', bestWave: 14, isMe: true },
  ],
};

const jsonResponse = (status: number, body: unknown) =>
  ({ status, ok: status >= 200 && status < 300, json: async () => body }) as Response;

/** 받은 토큰으로 한 번 부르고, 401이면 새 토큰으로 한 번 더 부르는 가짜 세션 */
function fakeSession(tokens: string[]) {
  let i = 0;
  return {
    async withAccessToken<V>(call: (token: string) => Promise<{ unauthorized: boolean; value: V }>) {
      const first = await call(tokens[i]);
      if (!first.unauthorized) return first.value;
      i += 1;
      if (i >= tokens.length) return null;
      const second = await call(tokens[i]);
      return second.unauthorized ? null : second.value;
    },
  };
}

describe('랭킹 응답 읽기', () => {
  it('계약 모양을 그대로 읽는다', () => {
    expect(parseRankingBoard(board)?.entries[1]).toEqual({ rank: 2, nickname: '게스트2', weaponCode: 'BASIC', bestWave: 14, isMe: true });
    expect(parseMyRanking({ period: 'ALL', periodStart: null, periodEnd: null, totalPlayers: 0, rank: null, bestWave: null, weaponCode: null }))
      .toEqual({ period: 'ALL', totalPlayers: 0, rank: null, bestWave: null, weaponCode: null });
  });

  it('모양이 틀리면 null', () => {
    expect(parseRankingBoard({ ...board, entries: [{ rank: '1' }] })).toBeNull();
    expect(parseRankingBoard({ ...board, period: 'MONTHLY' })).toBeNull();
    expect(parseMyRanking({ period: 'ALL', totalPlayers: 3, rank: 1.5, bestWave: 2, weaponCode: 'BASIC' })).toBeNull();
  });
});

describe('랭킹 API', () => {
  it('토큰을 붙여 부르고, 401이면 새 토큰으로 한 번 더 부른다', async () => {
    const seen: string[] = [];
    const fetchFn = jest.fn(async (url: string, init: RequestInit) => {
      const auth = (init.headers as Record<string, string>).Authorization;
      seen.push(`${url} ${auth}`);
      return auth === 'Bearer old' ? jsonResponse(401, { code: 'UNAUTHORIZED' }) : jsonResponse(200, board);
    }) as unknown as typeof fetch;
    const api = createRankingApi(createAuthorizedRequest('http://server:8080/', fakeSession(['old', 'new']), { fetchFn }));

    const result = await api.top('weekly');
    expect(result.kind).toBe('ok');
    expect(seen).toEqual([
      'http://server:8080/ranking?period=weekly Bearer old',
      'http://server:8080/ranking?period=weekly Bearer new',
    ]);
  });

  it('로그인하지 못하면(토큰 없음) unreachable, 400은 rejected', async () => {
    const fetchFn = jest.fn(async () => jsonResponse(400, { code: 'BAD_REQUEST' })) as unknown as typeof fetch;
    const signedOut = { withAccessToken: async () => null };
    expect((await createRankingApi(createAuthorizedRequest('http://s', signedOut, { fetchFn })).mine('all')).kind).toBe('unreachable');
    const result = await createRankingApi(createAuthorizedRequest('http://s', fakeSession(['t']), { fetchFn })).mine('all');
    expect(result).toEqual({ kind: 'rejected', status: 400, code: 'BAD_REQUEST' });
  });
});

describe('실제 SessionManager와 함께', () => {
  let issued = 0;
  const authResponse = (): AuthResponse => {
    issued += 1;
    return {
      user: { id: 'u-1', nickname: '게스트1', isGuest: true, createdAt: '2027-01-01T00:00:00Z' },
      tokens: {
        accessToken: `access-${issued}`,
        accessTokenExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
        refreshToken: `refresh-${issued}`,
        refreshTokenExpiresAt: '2099-01-01T00:00:00Z',
      },
    };
  };
  const memory = (): SecureStorage => {
    const data = new Map<string, string>();
    return {
      getItemAsync: async (k) => data.get(k) ?? null,
      setItemAsync: async (k, v) => void data.set(k, v),
      deleteItemAsync: async (k) => void data.delete(k),
    };
  };
  const authApi = (): AuthApi => ({
    startGuest: jest.fn(async () => ({ kind: 'ok' as const, value: authResponse() })),
    refresh: jest.fn(async () => ({ kind: 'ok' as const, value: authResponse() })),
    me: jest.fn(),
  });

  it('401이면 refresh로 새 토큰을 받아 한 번만 다시 부르고, 또 401이면 rejected', async () => {
    const api = authApi();
    const session = new SessionManager(api, memory());
    await session.start();
    const seen: string[] = [];
    const fetchFn = jest.fn(async (_url: string, init: RequestInit) => {
      seen.push((init.headers as Record<string, string>).Authorization);
      return jsonResponse(401, { code: 'UNAUTHORIZED' });
    }) as unknown as typeof fetch;

    const result = await createRankingApi(createAuthorizedRequest('http://s', session, { fetchFn })).top('all');
    expect(seen).toEqual(['Bearer access-1', 'Bearer access-2']);
    expect(api.refresh).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ kind: 'rejected', status: 401, code: 'UNAUTHORIZED' });
  });
});

describe('requestJson', () => {
  it('204는 parse에 null을 넘긴다', async () => {
    const fetchFn = jest.fn(async () => ({ status: 204, ok: true, json: async () => { throw new Error('본문 없음'); } }) as unknown as Response);
    const result = await requestJson('http://s', '/rooms/1234/leave', { method: 'POST' }, (raw) => (raw === null ? 'done' : null), {
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(result).toEqual({ kind: 'ok', value: 'done' });
  });
});
