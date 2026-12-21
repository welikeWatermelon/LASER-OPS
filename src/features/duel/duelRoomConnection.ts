import { type DuelMatchView, EMPTY_MATCH, reduceMatch, toServerTime } from '@/game/duelMatch';
import { ServerHitAuthority } from '@/game/hitAuthority';
import { parseMatchMessage } from '@/net/matchMessages';
import type { ShotInput } from '@/net/protocol';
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
  /** 경기 화면 상태 (서버 메시지로만 바뀐다) */
  match: DuelMatchView;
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
  now?: () => number;
};

const MAX_BACKOFF_MS = 5000;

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
  /** 지금 연결에서 상태를 받아 본 경기 (같은 경기를 두 번 구독하지 않게) */
  private watchedMatches = new Set<string>();
  private snapshot: DuelRoomSnapshot = { status: 'connecting', room: null, closed: false, lastError: null, match: EMPTY_MATCH };
  private readonly schedule: (fn: () => void, ms: number) => unknown;
  private readonly cancel: (handle: unknown) => void;
  private readonly now: () => number;

  /**
   * 1:1 판정 주체. 게임 코어는 이걸 connect()해서 서버가 확정한 명중만 받는다 (CLAUDE.md 원칙 1).
   * 발사는 지금 경기의 /app/matches/{id}/fire로, 시각은 서버 시계로 바꿔 보낸다.
   */
  readonly hitAuthority: ServerHitAuthority;

  constructor(private readonly options: DuelRoomConnectionOptions) {
    this.schedule = options.schedule ?? ((fn, ms) => setTimeout(fn, ms));
    this.cancel = options.cancel ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    this.now = options.now ?? Date.now;
    this.hitAuthority = new ServerHitAuthority(
      (shot: ShotInput) => {
        const matchId = this.snapshot.match.matchId;
        return matchId !== null && (this.client?.send(`/app/matches/${matchId}/fire`, shot) ?? false);
      },
      (local) => toServerTime(this.snapshot.match, local),
    );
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
    this.watchedMatches = new Set();
    client.subscribe('/user/queue/room', (body) => this.onRoomMessage(body));
    client.subscribe('/user/queue/match', (body) => this.onMatchMessage(body));
    client.subscribe(`/app/rooms/${code}/state`, (body) => this.onRoomMessage(body));
    client.connect();
  }

  private onRoomMessage(body: unknown) {
    this.update(applyRoomMessage(this.snapshot, body, this.options.code));
    this.watchMatchState();
  }

  /**
   * 방이 경기 중인데 이 연결에서 그 경기 상태를 아직 안 받았으면 한 번 받는다 (realtime.md 재접속).
   * 앱을 새로 켰거나, 끊긴 사이에 경기가 시작됐거나, 다시 연결한 경우 모두 여기로 온다.
   */
  private watchMatchState() {
    const client = this.client;
    const room = this.snapshot.room;
    if (!client || room?.state !== 'PLAYING' || !room.matchId || this.watchedMatches.has(room.matchId)) return;
    const matchId = room.matchId;
    this.watchedMatches.add(matchId);
    let unsubscribe: (() => void) | null = null;
    let answered = false;
    unsubscribe = client.subscribe(`/app/matches/${matchId}/state`, (body) => {
      answered = true;
      unsubscribe?.();
      this.onMatchMessage(body);
    });
    if (answered) unsubscribe();
  }

  private onMatchMessage(body: unknown) {
    const message = parseMatchMessage(body);
    if (!message) return;
    const next = reduceMatch(this.snapshot.match, message, this.now());
    if (next === this.snapshot.match) return;
    // 화면 상태가 받아들인 명중만 판정 주체로 넘긴다 (다른 경기·지난 판 HIT은 둘 다 버린다)
    if (message.type === 'HIT') this.hitAuthority.receive(message);
    this.update({ ...this.snapshot, match: next });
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
