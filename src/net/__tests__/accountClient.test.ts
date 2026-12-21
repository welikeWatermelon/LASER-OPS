import { checkNickname, createAccountApi } from '../accountClient';

describe('닉네임 규칙 (서버 auth.md PATCH /me와 같게)', () => {
  it.each([
    ['  레이저_King7 ', '레이저_King7'],
    ['레이저'.normalize('NFD'), '레이저'],
  ])('%s → 통과', (raw, value) => {
    expect(checkNickname(raw)).toEqual({ ok: true, value });
  });

  it.each(['a', '열세글자를넘는아주긴닉네임이다', '게스트12345678', '요원00000001', '탈퇴-abc', 'ADMIN1', '운영자', '이모지😀', '공 백', 'ㄱㄴ'])(
    '%s → 거절',
    (raw) => {
      expect(checkNickname(raw).ok).toBe(false);
    },
  );
});

describe('계정 API', () => {
  it('닉네임은 PATCH /me, 탈퇴는 DELETE /me (204)', async () => {
    const calls: { path: string; init: RequestInit }[] = [];
    const request = (async (path: string, init: RequestInit, parse: (raw: unknown) => unknown) => {
      calls.push({ path, init });
      const value = init.method === 'DELETE' ? parse(null) : parse({ id: 'u', nickname: '레이저', isGuest: true, createdAt: '2027-01-01T00:00:00Z' });
      return { kind: 'ok', value };
    }) as never;
    const api = createAccountApi(request);
    const renamed = await api.changeNickname('레이저');
    expect(renamed).toMatchObject({ kind: 'ok', value: { nickname: '레이저' } });
    expect(calls[0]).toMatchObject({ path: '/me', init: { method: 'PATCH', body: JSON.stringify({ nickname: '레이저' }) } });
    expect(await api.deleteAccount()).toEqual({ kind: 'ok', value: true });
    expect(calls[1].init.method).toBe('DELETE');
  });
});
