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
  /** 연결이 계속 실패할 때 (토큰이 서버에서 거절됐을 수 있다) 다음에 새 토큰을 받게 한다 */
  invalidateAccessToken?: (token: string) => void;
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
export function applyRoomMessage(current: DuelRoomSnapshot, message: unknown, code?: string): DuelRoomSnapshot {
  if (typeof message !== 'object' || message === null) return current;
  const { type, room, code: messageCode } = message as { type?: unknown; room?: unknown; code?: unknown };
  // 나에게 오는 큐라서 다른 기기에서 들어간 다른 방 소식이 올 수도 있다
  if (code !== undefined && messageCode !== undefined && messageCode !== code) return current;
  if (type === 'ROOM_CLOSED') return { ...current, closed: true };
  if (type !== 'ROOM_STATE') return current;
  const parsed = parseRoom(room);
  if (!parsed) return current;
  if (code !== undefined && parsed.code !== code) return current;
  if (current.room && parsed.version < current.room.version) return current;
  // REST에서 받은 공유 링크는 실시간 상태에 없으므로 이어서 쓴다
  return { ...current, closed: false, room: { ...parsed, joinUrl: parsed.joinUrl ?? current.room?.joinUrl ?? null } };
}

export class DuelRoomConnection {
  private client: StompClient | null = null;
  private stopped = false;
  /** start/stop마다 바뀐다. 늦게 끝난 옛 open()이 새 연결을 만들지 않게 한다 */
  private generation = 0;
  /** CONNECTED까지 못 간 연속 실패 수 */
  private failuresBeforeConnect = 0;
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

  /**
   * REST로 받은 방. 실시간 상태가 아직 없을 때만 그대로 쓰고, 있으면 공유 링크만 가져온다
   * (REST 응답에는 무기·경기 id가 없어서 같은 version이어도 실시간 상태를 덮으면 안 된다)
   */
  seed(room: LobbyRoom) {
    if (room.code !== this.options.code) return;
    if (!this.snapshot.room) {
      this.update(applyRoomMessage(this.snapshot, { type: 'ROOM_STATE', room }, this.options.code));
    } else if (!this.snapshot.room.joinUrl && room.joinUrl) {
      this.update({ ...this.snapshot, room: { ...this.snapshot.room, joinUrl: room.joinUrl } });
    }
  }

  start() {
    this.stopped = false;
    this.generation += 1;
    this.update({ ...this.snapshot, status: 'connecting' });
    void this.open(this.generation);
  }

  stop() {
    this.stopped = true;
    this.generation += 1;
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

  private async open(generation: number) {
    let token: string | null = null;
    try {
      token = await this.options.getAccessToken();
    } catch {
      token = null;
    }
    if (this.stopped || generation !== this.generation) return;
    if (!token) {
      this.retryLater();
      return;
    }
    // 두 번 넘게 연결까지 못 갔으면 토큰이 거절됐을 수 있다. 다음에는 새로 받는다
    if (this.failuresBeforeConnect >= 2) this.options.invalidateAccessToken?.(token);
    const { code } = this.options;
    const client = new StompClient({
      url: webSocketUrl(this.options.baseUrl),
      headers: { Authorization: `Bearer ${token}` },
      socketFactory: this.options.socketFactory,
      heartbeatMs: this.options.heartbeatMs,
      onConnected: () => {
        if (this.client !== client) return;
        this.attempt = 0;
        this.failuresBeforeConnect = 0;
        this.update({ ...this.snapshot, status: 'connected' });
      },
      onClosed: () => {
        if (this.client !== client) return;
        if (!client.isConnected && this.snapshot.status !== 'connected') this.failuresBeforeConnect += 1;
        this.client = null;
        if (!this.stopped) this.retryLater();
      },
    });
    this.client = client;
    client.subscribe('/user/queue/errors', (body) => {
      const { code: errorCode, message } = (body ?? {}) as { code?: unknown; message?: unknown };
      if (typeof errorCode === 'string') this.update({ ...this.snapshot, lastError: { code: errorCode, message: String(message ?? '') } });
    });
    client.subscribe('/user/queue/room', (body) => this.update(applyRoomMessage(this.snapshot, body, code)));
    client.subscribe('/user/queue/match', (body) => {
      const type = typeof body === 'object' && body !== null ? String((body as { type?: unknown }).type) : 'UNKNOWN';
      const events = [...this.snapshot.matchEvents, { type, raw: body }].slice(-MAX_MATCH_EVENTS);
      this.update({ ...this.snapshot, matchEvents: events });
    });
    client.subscribe(`/app/rooms/${code}/state`, (body) => this.update(applyRoomMessage(this.snapshot, body, code)));
    client.connect();
  }

  private retryLater() {
    this.update({ ...this.snapshot, status: 'reconnecting' });
    const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** this.attempt);
    this.attempt += 1;
    const generation = this.generation;
    this.retryHandle = this.schedule(() => {
      this.retryHandle = null;
      if (!this.stopped && generation === this.generation) void this.open(generation);
    }, delay);
  }

  private update(next: DuelRoomSnapshot) {
    this.snapshot = next;
    this.options.onChange(next);
  }
}
