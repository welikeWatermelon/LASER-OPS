import { checkNickname, createAccountApi, describeAccountError } from '../accountClient';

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

describe('닉네임 예약어 안내', () => {
  it.each([
    ['게스트10', '게스트'],
    ['요원123', '요원'],
    ['탈퇴회원', '탈퇴'],
    ['운영자님', '운영자'],
    ['Admin_1', '운영자'],
  ])('%s는 이유(%s)와 함께 막힌다', (name, word) => {
    const r = checkNickname(name);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.toLowerCase()).toContain(word.toLowerCase());
  });
});

test('서버 오류 코드마다 다른 안내 (모양 오류와 예약어를 나눔, auth.md)', () => {
  expect(describeAccountError('BAD_NICKNAME')).toContain('2~12자');
  expect(describeAccountError('RESERVED_NICKNAME')).toContain('쓸 수 없어요');
  expect(describeAccountError('RESERVED_NICKNAME')).not.toBe(describeAccountError('BAD_NICKNAME'));
  expect(describeAccountError('NICKNAME_TAKEN')).toBe('이미 쓰는 닉네임이에요');
});

