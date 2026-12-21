import type { ApiResult, AuthApi, AuthResponse, UserInfo } from '../../net/authClient';
import { REFRESH_TOKEN_KEY, type SecureStorage, SessionManager } from '../sessionManager';

const NOW = Date.parse('2027-01-01T00:00:00Z');
const user: UserInfo = { id: 'u-1', nickname: '게스트12345678', isGuest: true, createdAt: '2027-01-01T00:00:00Z' };

let issued = 0;
function authResponse(accessMinutes = 60): AuthResponse {
  issued += 1;
  return {
    user,
    tokens: {
      accessToken: `access-${issued}`,
      accessTokenExpiresAt: new Date(NOW + accessMinutes * 60_000).toISOString(),
      refreshToken: `refresh-${issued}`,
      refreshTokenExpiresAt: '2027-03-02T00:00:00Z',
    },
  };
}

const ok = <T>(value: T): ApiResult<T> => ({ kind: 'ok', value });
const rejected = (status = 401): ApiResult<never> => ({ kind: 'rejected', status, code: 'INVALID_REFRESH_TOKEN' });
const unreachable: ApiResult<never> = { kind: 'unreachable', reason: 'Network request failed' };

function memoryStorage(saved?: string): SecureStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  if (saved) data.set(REFRESH_TOKEN_KEY, saved);
  return {
    data,
    getItemAsync: async (key) => data.get(key) ?? null,
    setItemAsync: async (key, value) => {
      data.set(key, value);
    },
    deleteItemAsync: async (key) => {
      data.delete(key);
    },
  };
}

function fakeApi(overrides: Partial<Record<keyof AuthApi, jest.Mock>> = {}) {
  return {
    startGuest: overrides.startGuest ?? jest.fn(async () => ok(authResponse())),
    refresh: overrides.refresh ?? jest.fn(async () => ok(authResponse())),
    me: overrides.me ?? jest.fn(async () => ok(user)),
  };
}

beforeEach(() => {
  issued = 0;
});

describe('게스트 세션 (docs/contracts/auth.md)', () => {
  test('저장된 토큰이 없으면 게스트를 시작하고 refresh token을 보안 저장소에 둔다', async () => {
    const api = fakeApi();
    const storage = memoryStorage();
    const state = await new SessionManager(api, storage, () => NOW).start();

    expect(state).toEqual({ status: 'signed-in', user });
    expect(api.startGuest).toHaveBeenCalledTimes(1);
    expect(api.refresh).not.toHaveBeenCalled();
    expect(storage.data.get(REFRESH_TOKEN_KEY)).toBe('refresh-1');
  });

  test('저장된 토큰이 있으면 게스트를 새로 만들지 않고 refresh, 새 토큰으로 바꿔 저장', async () => {
    const api = fakeApi();
    const storage = memoryStorage('saved-token');
    await new SessionManager(api, storage, () => NOW).start();

    expect(api.refresh).toHaveBeenCalledWith('saved-token');
    expect(api.startGuest).not.toHaveBeenCalled();
    expect(storage.data.get(REFRESH_TOKEN_KEY)).toBe('refresh-1');
  });

  test('서버가 refresh를 401로 거절하면 토큰을 지우고 게스트를 새로 시작한다', async () => {
    const api = fakeApi({ refresh: jest.fn(async () => rejected(401)) });
    const storage = memoryStorage('stolen-or-expired');
    const state = await new SessionManager(api, storage, () => NOW).start();

    expect(state.status).toBe('signed-in');
    expect(api.startGuest).toHaveBeenCalledTimes(1);
    expect(storage.data.get(REFRESH_TOKEN_KEY)).toBe('refresh-1');
  });

  test('401이 아닌 4xx(요청 제한 등)로는 계정을 버리지 않는다', async () => {
    const api = fakeApi({ refresh: jest.fn(async () => rejected(429)) });
    const storage = memoryStorage('saved-token');
    const state = await new SessionManager(api, storage, () => NOW).start();

    expect(state).toEqual({ status: 'offline', reason: 'HTTP 429', hasSavedAccount: true });
    expect(api.startGuest).not.toHaveBeenCalled();
    expect(storage.data.get(REFRESH_TOKEN_KEY)).toBe('saved-token');
  });

  test('오프라인이면 저장된 토큰을 지우지 않고, 게스트도 새로 만들지 않는다', async () => {
    const api = fakeApi({ refresh: jest.fn(async () => unreachable) });
    const storage = memoryStorage('saved-token');
    const state = await new SessionManager(api, storage, () => NOW).start();

    expect(state).toEqual({ status: 'offline', reason: 'Network request failed', hasSavedAccount: true });
    expect(api.startGuest).not.toHaveBeenCalled();
    expect(storage.data.get(REFRESH_TOKEN_KEY)).toBe('saved-token');
  });

  test('처음부터 오프라인이면 계정 없이 offline', async () => {
    const api = fakeApi({ startGuest: jest.fn(async () => unreachable) });
    const state = await new SessionManager(api, memoryStorage(), () => NOW).start();
    expect(state).toEqual({ status: 'offline', reason: 'Network request failed', hasSavedAccount: false });
  });

  test('서버 주소가 없으면 no-server', async () => {
    expect(await new SessionManager(null, memoryStorage(), () => NOW).start()).toEqual({ status: 'no-server' });
  });

  test('access token이 유효하면 서버에 다시 묻지 않는다', async () => {
    const api = fakeApi();
    const manager = new SessionManager(api, memoryStorage(), () => NOW);
    await manager.start();

    expect(await manager.getAccessToken()).toBe('access-1');
    expect(api.refresh).not.toHaveBeenCalled();
  });

  test('access token 만료 30초 전부터는 refresh로 새로 받는다', async () => {
    let now = NOW;
    const api = fakeApi();
    const manager = new SessionManager(api, memoryStorage(), () => now);
    await manager.start(); // access-1, 60분짜리

    now = NOW + 59 * 60_000 + 31_000;
    expect(await manager.getAccessToken()).toBe('access-2');
    expect(api.refresh).toHaveBeenCalledWith('refresh-1');
  });

  test('여러 곳에서 동시에 토큰을 달라고 해도 refresh는 한 번만 (회전 토큰을 두 번 쓰지 않게)', async () => {
    let release: () => void = () => {};
    const api = fakeApi({
      refresh: jest.fn(
        () =>
          new Promise<ApiResult<AuthResponse>>((resolve) => {
            release = () => resolve(ok(authResponse()));
          }),
      ),
    });
    const manager = new SessionManager(api, memoryStorage('saved-token'), () => NOW);

    const calls = [manager.getAccessToken(), manager.getAccessToken(), manager.start()];
    // 저장소를 읽은 뒤에야 refresh가 불리므로, 불릴 때까지 기다렸다가 응답을 보낸다
    while (api.refresh.mock.calls.length === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    const [a, b] = await Promise.all(calls);

    expect(api.refresh).toHaveBeenCalledTimes(1);
    expect(a).toBe('access-1');
    expect(b).toBe('access-1');
  });

  test('API가 401을 주면 토큰을 새로 받아 한 번만 다시 부른다', async () => {
    const api = fakeApi();
    const manager = new SessionManager(api, memoryStorage(), () => NOW);
    await manager.start();

    const seen: string[] = [];
    const result = await manager.withAccessToken(async (token) => {
      seen.push(token);
      return token === 'access-1' ? { unauthorized: true, value: null } : { unauthorized: false, value: 'data' };
    });

    expect(result).toBe('data');
    expect(seen).toEqual(['access-1', 'access-2']);
  });

  test('다시 불러도 401이면 더 반복하지 않고 null', async () => {
    const manager = new SessionManager(fakeApi(), memoryStorage(), () => NOW);
    await manager.start();
    const call = jest.fn(async () => ({ unauthorized: true, value: 'never' }));

    expect(await manager.withAccessToken(call)).toBeNull();
    expect(call).toHaveBeenCalledTimes(2);
  });

  test('보안 저장소를 읽지 못하면(잠금 상태 등) 게스트를 새로 만들지 않는다 (저장된 계정 보호)', async () => {
    const api = fakeApi();
    const storage: SecureStorage = {
      getItemAsync: async () => {
        throw new Error('keychain locked');
      },
      setItemAsync: async () => {},
      deleteItemAsync: async () => {},
    };
    const state = await new SessionManager(api, storage, () => NOW).start();

    expect(state).toEqual({ status: 'offline', reason: '보안 저장소를 읽지 못함', hasSavedAccount: true });
    expect(api.startGuest).not.toHaveBeenCalled();
  });

  test('저장소에 쓰지 못해도 다음 refresh는 메모리의 최신 토큰으로 한다 (옛 토큰 재사용 방지)', async () => {
    let now = NOW;
    const api = fakeApi();
    const storage = memoryStorage('r0');
    storage.setItemAsync = async () => {
      throw new Error('keychain write failed');
    };
    const manager = new SessionManager(api, storage, () => now);

    await manager.start(); // r0 → refresh-1 (저장 실패)
    now = NOW + 61 * 60_000;
    await manager.getAccessToken(); // refresh-1로 해야 한다

    expect(api.refresh.mock.calls.map((call) => call[0])).toEqual(['r0', 'refresh-1']);
  });

  test('늦게 도착한 옛 토큰의 401이 새로 받은 토큰을 버리지 않는다', async () => {
    const api = fakeApi();
    const manager = new SessionManager(api, memoryStorage(), () => NOW);
    await manager.start(); // access-1

    // A: access-1로 401 → refresh로 access-2
    await manager.withAccessToken(async (token) =>
      token === 'access-1' ? { unauthorized: true, value: null } : { unauthorized: false, value: 'a' },
    );
    // B: 예전에 access-1로 보냈던 요청의 401이 늦게 도착 → access-2를 버리면 안 된다
    const seen: string[] = [];
    await manager.withAccessToken(async (token) => {
      seen.push(token);
      return { unauthorized: false, value: 'b' };
    });

    expect(seen).toEqual(['access-2']);
    expect(api.refresh).toHaveBeenCalledTimes(1);
  });

  test('refresh가 400(토큰 모양 오류)이면 토큰을 버리고 새 게스트로', async () => {
    const api = fakeApi({ refresh: jest.fn(async () => rejected(400)) });
    const storage = memoryStorage('x'.repeat(200));
    const state = await new SessionManager(api, storage, () => NOW).start();

    expect(state.status).toBe('signed-in');
    expect(api.startGuest).toHaveBeenCalledTimes(1);
  });

  test('탈퇴 뒤 아직 그 계정이면 토큰을 지우고 새 게스트로', async () => {
    const api = fakeApi();
    const storage = memoryStorage('refresh-old');
    const manager = new SessionManager(api, storage, () => NOW);
    await manager.start();
    const changes: string[] = [];
    manager.subscribe((s) => changes.push(s.status));
    const guest2 = { ...user, id: 'u-2' };
    api.startGuest.mockImplementationOnce(async () => ok({ ...authResponse(), user: guest2 }));
    const state = await manager.restartAfterDeletion('u-1');
    expect(state).toEqual({ status: 'signed-in', user: guest2 });
    expect(api.startGuest).toHaveBeenCalledTimes(1);
    expect(storage.data.get(REFRESH_TOKEN_KEY)).not.toBe('refresh-old');
    expect(changes).toEqual(['signed-in']);
  });

  test('탈퇴 직후 다른 요청이 이미 새 게스트를 만들었으면 그 계정을 그대로 쓴다 (게스트는 하나만)', async () => {
    const api = fakeApi();
    const manager = new SessionManager(api, memoryStorage(), () => NOW);
    await manager.start(); // u-1
    const guest2 = { ...user, id: 'u-2' };
    api.startGuest.mockImplementationOnce(async () => ok({ ...authResponse(), user: guest2 }));
    // 옛 토큰이 401 → refresh 401 → 새 게스트
    api.refresh.mockImplementationOnce(async () => rejected(401));
    await manager.withAccessToken(async () => ({ unauthorized: true, value: 'x' }));
    expect(manager.currentUser?.id).toBe('u-2');
    const state = await manager.restartAfterDeletion('u-1');
    expect(state).toEqual({ status: 'signed-in', user: guest2 });
    expect(api.startGuest).toHaveBeenCalledTimes(2);
  });

  test('토큰을 새로 받는 사이 다른 계정이 되면 요청을 그 계정으로 다시 보내지 않는다', async () => {
    const api = fakeApi();
    const manager = new SessionManager(api, memoryStorage('refresh-old'), () => NOW);
    await manager.start(); // u-1
    api.refresh.mockImplementationOnce(async () => rejected(401));
    api.startGuest.mockImplementationOnce(async () => ok({ ...authResponse(), user: { ...user, id: 'u-9' } }));
    const tokens: string[] = [];
    const result = await manager.withAccessToken(async (token) => {
      tokens.push(token);
      return { unauthorized: true, value: 'deleted' };
    });
    expect(result).toBeNull();
    expect(tokens).toHaveLength(1);
  });

  test('닉네임을 바꾸면 계정 정보만 바뀐다', async () => {
    const manager = new SessionManager(fakeApi(), memoryStorage(), () => NOW);
    await manager.start();
    const renamed = { ...user, nickname: '레이저' };
    expect(manager.updateUser(renamed)).toEqual({ status: 'signed-in', user: renamed });
    expect(manager.currentUser?.nickname).toBe('레이저');
    // 늦게 온 다른 계정의 응답은 무시
    expect(manager.updateUser({ ...user, id: 'someone-else', nickname: '남' })).toEqual({ status: 'signed-in', user: renamed });
  });
});
