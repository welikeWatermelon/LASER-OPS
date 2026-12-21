import { type ApiResult, type AuthorizedRequest, isRecord, isText } from './http';

/** 계약: docs/contracts/rooms.md, realtime.md (ROOM_STATE) */
export type RoomStateName = 'WAITING' | 'PLAYING' | 'FINISHED';

export type DuelSettings = { wager: string; bestOf: number; roundSeconds: number; evenFooting: boolean };

export type LobbyPlayer = {
  nickname: string;
  isHost: boolean;
  isMe: boolean;
  ready: boolean;
  /** 실시간 상태에만 있다 (REST 응답에는 없음) */
  weaponCode: string | null;
};

/** REST 응답(RoomView)과 실시간 ROOM_STATE를 같은 모양으로 읽는다 */
export type LobbyRoom = {
  code: string;
  state: RoomStateName;
  version: number;
  maxPlayers: number;
  players: LobbyPlayer[];
  settings: DuelSettings;
  expiresAt: string;
  /** REST 응답에만 있다 */
  joinUrl: string | null;
  /** 경기 중이거나 끝난 방 (실시간 상태에만 있다) */
  matchId: string | null;
};

export const BEST_OF_OPTIONS = [1, 3, 5] as const;
export const ROUND_SECONDS_OPTIONS = [60, 90, 120] as const;
export const MAX_WAGER_LENGTH = 40;

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isState = (v: unknown): v is RoomStateName => v === 'WAITING' || v === 'PLAYING' || v === 'FINISHED';

function parseSettings(raw: unknown): DuelSettings | null {
  if (!isRecord(raw)) return null;
  const { wager, bestOf, roundSeconds, evenFooting } = raw;
  if (typeof wager !== 'string' || !isInt(bestOf) || !isInt(roundSeconds) || typeof evenFooting !== 'boolean') return null;
  return { wager, bestOf, roundSeconds, evenFooting };
}

function parsePlayer(raw: unknown): LobbyPlayer | null {
  if (!isRecord(raw)) return null;
  const { nickname, isHost, isMe, ready, weaponCode } = raw;
  if (!isText(nickname) || typeof isHost !== 'boolean' || typeof isMe !== 'boolean' || typeof ready !== 'boolean') return null;
  if (weaponCode !== undefined && weaponCode !== null && !isText(weaponCode)) return null;
  return { nickname, isHost, isMe, ready, weaponCode: weaponCode ?? null };
}

export function parseRoom(raw: unknown): LobbyRoom | null {
  if (!isRecord(raw)) return null;
  const { code, state, version, maxPlayers, players, settings, expiresAt, joinUrl, matchId } = raw;
  if (!isText(code) || !/^[0-9]{4}$/.test(code) || !isState(state) || !isInt(version) || !isInt(maxPlayers)) return null;
  if (!Array.isArray(players) || !isText(expiresAt)) return null;
  const parsedPlayers = players.map(parsePlayer);
  const parsedSettings = parseSettings(settings);
  if (parsedPlayers.some((p) => p === null) || !parsedSettings) return null;
  if (joinUrl !== undefined && joinUrl !== null && !isText(joinUrl)) return null;
  if (matchId !== undefined && matchId !== null && !isText(matchId)) return null;
  return {
    code,
    state,
    version,
    maxPlayers,
    players: parsedPlayers as LobbyPlayer[],
    settings: parsedSettings,
    expiresAt,
    joinUrl: joinUrl ?? null,
    matchId: matchId ?? null,
  };
}

export type RoomApi = {
  create(): Promise<ApiResult<LobbyRoom>>;
  find(code: string): Promise<ApiResult<LobbyRoom>>;
  join(code: string): Promise<ApiResult<LobbyRoom>>;
  leave(code: string): Promise<ApiResult<true>>;
  updateSettings(code: string, change: Partial<DuelSettings>): Promise<ApiResult<LobbyRoom>>;
  /** 복수전: 끝난 방을 같은 규칙으로 대기로 되돌린다. 상대가 먼저 눌렀어도 성공 */
  rematch(code: string): Promise<ApiResult<LobbyRoom>>;
};

const json = (body: unknown): RequestInit => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export function createRoomApi(request: AuthorizedRequest): RoomApi {
  return {
    create: () => request('/rooms', { method: 'POST', ...json({ mode: 'DUEL' }) }, parseRoom),
    find: (code) => request(`/rooms/${encodeURIComponent(code)}`, { method: 'GET' }, parseRoom),
    join: (code) => request(`/rooms/${encodeURIComponent(code)}/join`, { method: 'POST' }, parseRoom),
    leave: (code) => request(`/rooms/${encodeURIComponent(code)}/leave`, { method: 'POST' }, () => true as const),
    updateSettings: (code, change) =>
      request(`/rooms/${encodeURIComponent(code)}/settings`, { method: 'PATCH', ...json(change) }, parseRoom),
    rematch: (code) => request(`/rooms/${encodeURIComponent(code)}/rematch`, { method: 'POST' }, parseRoom),
  };
}

/** 서버 거절 코드 → 사람이 읽는 문구 (rooms.md, realtime.md) */
export function describeRoomError(code: string | null): string {
  switch (code) {
    case 'ROOM_NOT_FOUND':
      return '방이 없거나 끝났어요. 코드를 다시 확인해 주세요';
    case 'ROOM_FULL':
      return '방이 꽉 찼어요';
    case 'ROOM_NOT_WAITING':
      return '이미 시작한 방이에요';
    case 'TOO_MANY_REQUESTS':
    case 'RATE_LIMITED':
      return '요청이 너무 많아요. 잠시 후 다시 시도해 주세요';
    case 'ALREADY_IN_OTHER_ROOM':
      return '다른 방에 들어가 있어요. 그 방에서 먼저 나와 주세요';
    case 'NOT_HOST':
      return '방장만 바꿀 수 있어요';
    case 'NOT_IN_ROOM':
      return '방에 들어와 있지 않아요';
    case 'UNKNOWN_WEAPON':
      return '지금 쓸 수 없는 무기예요. 설정을 새로 받아 주세요';
    case 'ROOM_CODE_EXHAUSTED':
      return '지금 방이 너무 많아요. 잠시 후 다시 시도해 주세요';
    case 'FORBIDDEN':
      return '이 방에 들어와 있지 않아요';
    case 'BAD_REQUEST':
      return '요청 모양이 틀렸어요';
    default:
      return '처리하지 못했어요. 잠시 후 다시 시도해 주세요';
  }
}
