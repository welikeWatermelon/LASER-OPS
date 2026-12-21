/** 예: http://192.168.0.10:8080 (PC의 LAN IP). 비어 있으면 서버 없이 동작한다 (.env.example 참고) */
export const API_BASE_URL: string | null = process.env.EXPO_PUBLIC_API_BASE_URL?.trim() || null;

export const joinUrl = (baseUrl: string, path: string) => `${baseUrl.replace(/\/+$/, '')}${path}`;
