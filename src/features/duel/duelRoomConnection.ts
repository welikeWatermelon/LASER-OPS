import { type LobbyRoom, parseRoom } from '@/net/roomClient';
import { type SocketFactory, StompClient } from '@/net/stomp';

/**
 * 1:1 대기실 실시간 연결 (계약: docs/contracts/realtime.md). React Native를 쓰지 않아 jest로 테스트한다.
 * - 구독 순서: errors → room → match → 지금 상태(/app/rooms/{code}/state)
 * - ROOM_STATE는 version이 지금보다 작으면 버린다
 * - 끊기면 새 토큰으로 다시 연결한다 (1, 2, 4, 5초 …)
 */
export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'stopped';

export type DuelRoomSnapshot = {
  status: ConnectionStatus;
  room: LobbyRoom | null;
  /** 방장이 나가 방이 닫힘 */
  closed: boolean;
  /** 서버가 나에게 보낸 마지막 오류 */
  lastError: { code: string; message: string } | null;
  /** 경기 메시지 (경기 화면을 만들기 전까지 확인용) */
  matchEvents: { type: string; raw: unknown }[];
};

export type DuelRoomConnectionOptions = {
  code: string;
  baseUrl: string;
  getAccessToken: () => Promise<string | null>;
  socketFactory: SocketFactory;
  onChange: (snapshot: DuelRoomSnapshot) => void;
  heartbeatMs?: number;
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
};

const MAX_BACKOFF_MS = 5000;
const MAX_MATCH_EVENTS = 50;

/** http(s)://host → ws(s)://host/ws */
export function webSocketUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, '').replace(/^http/, 'ws')}/ws`;
}

/** 받은 방 메시지를 지금 상태에 반영한다. 옛 version은 버린다 */
export function applyRoomMessage(current: DuelRoomSnapshot, message: unknown): DuelRoomSnapshot {
  if (typeof message !== 'object' || message === null) return current;
  const { type, room } = message as { type?: unknown; room?: unknown };
  if (type === 'ROOM_CLOSED') return { ...current, closed: true };
  if (type !== 'ROOM_STATE') return current;
  const parsed = parseRoom(room);
  if (!parsed) return current;
  if (current.room && parsed.version < current.room.version) return current;
  // REST에서 받은 공유 링크는 실시간 상태에 없으므로 이어서 쓴다
  return { ...current, closed: false, room: { ...parsed, joinUrl: parsed.joinUrl ?? current.room?.joinUrl ?? null } };
}

export class DuelRoomConnection {
  private client: StompClient | null = null;
  private stopped = false;
  private attempt = 0;
  private retryHandle: unknown = null;
  private snapshot: DuelRoomSnapshot = { status: 'connecting', room: null, closed: false, lastError: null, matchEvents: [] };
  private readonly schedule: (fn: () => void, ms: number) => unknown;
  private readonly cancel: (handle: unknown) => void;

  constructor(private readonly options: DuelRoomConnectionOptions) {
    this.schedule = options.schedule ?? ((fn, ms) => setTimeout(fn, ms));
    this.cancel = options.cancel ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  get current() {
    return this.snapshot;
  }

  /** REST로 받은 방(만들기·입장 응답)을 먼저 보여준다 */
  seed(room: LobbyRoom) {
    this.update(applyRoomMessage(this.snapshot, { type: 'ROOM_STATE', room }));
  }

  start() {
    this.stopped = false;
    void this.open();
  }

  stop() {
    this.stopped = true;
    if (this.retryHandle !== null) this.cancel(this.retryHandle);
    this.retryHandle = null;
    this.client?.disconnect();
    this.client = null;
    this.update({ ...this.snapshot, status: 'stopped' });
  }

  /** 준비 (무기 선택) / 준비 풀기 */
  setReady(ready: boolean, weaponCode?: string): boolean {
    return this.client?.send(`/app/rooms/${this.options.code}/ready`, ready ? { ready, weaponCode } : { ready }) ?? false;
  }

  clearError() {
    this.update({ ...this.snapshot, lastError: null });
  }

  private async open() {
    const token = await this.options.getAccessToken();
    if (this.stopped) return;
    if (!token) {
      this.retryLater();
      return;
    }
    const { code } = this.options;
    const client = new StompClient({
      url: webSocketUrl(this.options.baseUrl),
      headers: { Authorization: `Bearer ${token}` },
      socketFactory: this.options.socketFactory,
      heartbeatMs: this.options.heartbeatMs,
      onConnected: () => {
        this.attempt = 0;
        this.update({ ...this.snapshot, status: 'connected' });
      },
      onClosed: () => {
        if (this.client !== client) return;
        this.client = null;
        if (!this.stopped) this.retryLater();
      },
    });
    this.client = client;
    client.subscribe('/user/queue/errors', (body) => {
      const { code: errorCode, message } = (body ?? {}) as { code?: unknown; message?: unknown };
      if (typeof errorCode === 'string') this.update({ ...this.snapshot, lastError: { code: errorCode, message: String(message ?? '') } });
    });
    client.subscribe('/user/queue/room', (body) => this.update(applyRoomMessage(this.snapshot, body)));
    client.subscribe('/user/queue/match', (body) => {
      const type = typeof body === 'object' && body !== null ? String((body as { type?: unknown }).type) : 'UNKNOWN';
      const events = [...this.snapshot.matchEvents, { type, raw: body }].slice(-MAX_MATCH_EVENTS);
      this.update({ ...this.snapshot, matchEvents: events });
    });
    client.subscribe(`/app/rooms/${code}/state`, (body) => this.update(applyRoomMessage(this.snapshot, body)));
    client.connect();
  }

  private retryLater() {
    this.update({ ...this.snapshot, status: 'reconnecting' });
    const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** this.attempt);
    this.attempt += 1;
    this.retryHandle = this.schedule(() => {
      this.retryHandle = null;
      if (!this.stopped) void this.open();
    }, delay);
  }

  private update(next: DuelRoomSnapshot) {
    this.snapshot = next;
    this.options.onChange(next);
  }
}
