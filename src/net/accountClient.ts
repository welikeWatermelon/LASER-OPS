import { type UserInfo, parseUser } from './authClient';
import type { ApiResult, AuthorizedRequest } from './http';

/** 계약: docs/contracts/auth.md (PATCH /me, DELETE /me) */
export type AccountApi = {
  changeNickname(nickname: string): Promise<ApiResult<UserInfo>>;
  deleteAccount(): Promise<ApiResult<true>>;
};

export function createAccountApi(request: AuthorizedRequest): AccountApi {
  return {
    changeNickname: (nickname) =>
      request('/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nickname }) }, parseUser),
    deleteAccount: () => request('/me', { method: 'DELETE' }, () => true as const),
  };
}

const NICKNAME = /^[가-힣A-Za-z0-9_]{2,12}$/;
/** 서버가 정하는 이름과 헷갈리거나 운영자로 보일 수 있는 이름 (서버 AccountController와 같게) */
const RESERVED: { pattern: RegExp; reason: string }[] = [
  { pattern: /^게스트/, reason: "'게스트'로 시작하는 이름은 자동으로 붙는 이름이라 쓸 수 없어요" },
  { pattern: /^요원[0-9]+$/, reason: "'요원+숫자'는 자동으로 붙는 이름이라 쓸 수 없어요" },
  { pattern: /^탈퇴/, reason: "'탈퇴'로 시작하는 이름은 쓸 수 없어요" },
  { pattern: /^운영자/, reason: '운영자로 보일 수 있는 이름은 쓸 수 없어요' },
  { pattern: /^admin/i, reason: '운영자로 보일 수 있는 이름은 쓸 수 없어요' },
];

/**
 * 서버와 같은 닉네임 규칙 (auth.md PATCH /me). 맞으면 서버에 보낼 값, 아니면 이유.
 * 서버가 최종 판단하고(중복 등), 이건 보내기 전에 바로 알려주려는 것
 */
export function checkNickname(raw: string): { ok: true; value: string } | { ok: false; reason: string } {
  const value = raw.trim().normalize('NFC');
  if (!NICKNAME.test(value)) return { ok: false, reason: '한글·영문·숫자·_로 2~12자예요 (띄어쓰기·이모지는 안 돼요)' };
  const reserved = RESERVED.find((r) => r.pattern.test(value));
  if (reserved) return { ok: false, reason: reserved.reason };
  return { ok: true, value };
}

export function describeAccountError(code: string | null): string {
  switch (code) {
    case 'NICKNAME_TAKEN':
      return '이미 쓰는 닉네임이에요';
    case 'BAD_NICKNAME':
      return '닉네임은 한글·영문·숫자·_로 2~12자예요 (띄어쓰기·이모지는 안 돼요)';
    case 'RESERVED_NICKNAME':
      return '자동으로 붙는 이름(게스트·요원 번호)이나 탈퇴·운영자·admin으로 시작하는 이름은 쓸 수 없어요';
    case 'TOO_MANY_REQUESTS':
      return '너무 자주 바꿨어요. 잠시 후 다시 해 주세요';
    case 'UNAUTHORIZED':
      return '로그인이 풀렸어요. 앱을 다시 열어 주세요';
    default:
      return '처리하지 못했어요. 잠시 후 다시 시도해 주세요';
  }
}
