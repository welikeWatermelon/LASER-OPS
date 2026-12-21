/** 예: http://192.168.0.10:8080 (PC의 LAN IP). 비어 있으면 서버 없이 동작한다 (.env.example 참고) */
export const API_BASE_URL: string | null = process.env.EXPO_PUBLIC_API_BASE_URL?.trim() || null;

/**
 * 개발용 서버(내 PC·사설망)인지. 개발용 가짜 기록 버튼은 이 서버에서만 보여 운영 랭킹을 더럽히지 않게 한다
 */
export function isLocalServer(baseUrl: string | null): boolean {
  if (!baseUrl) return false;
  const host = baseUrl.replace(/^[a-z]+:\/\//i, '').split(/[/:]/)[0];
  return /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host.endsWith('.local');
}

export const joinUrl = (baseUrl: string, path: string) => `${baseUrl.replace(/\/+$/, '')}${path}`;
