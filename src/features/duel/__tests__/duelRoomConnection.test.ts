import type { SocketLike } from '@/net/stomp';

import { applyRoomMessage, DuelRoomConnection, type DuelRoomSnapshot, webSocketUrl } from '../duelRoomConnection';

const room = (version: number, extra: Record<string, unknown> = {}) => ({
  code: '4821',
  mode: 'DUEL',
  state: 'WAITING',
  version,
  maxPlayers: 2,
  players: [{ nickname: '게스트1', isHost: true, isMe: true, ready: false, weaponCode: null }],
  settings: { wager: '', bestOf: 3, roundSeconds: 90, evenFooting: false },
  expiresAt: '2026-12-21T13:30:00Z',
  matchId: null,
  ...extra,
});

const empty: DuelRoomSnapshot = { status: 'connected', room: null, closed: false, lastError: null, matchEvents: [] };

describe('applyRoomMessage', () => {
  it('version이 작은 상태는 버리고, 같거나 크면 바꾼다', () => {
    const v5 = applyRoomMessage(empty, { type: 'ROOM_STATE', room: room(5) });
    expect(v5.room?.version).toBe(5);
    expect(applyRoomMessage(v5, { type: 'ROOM_STATE', room: room(4) }).room?.version).toBe(5);
    expect(applyRoomMessage(v5, { type: 'ROOM_STATE', room: room(6, { state: 'PLAYING', matchId: 'm-1' }) }).room?.matchId).toBe('m-1');
  });

  it('공유 링크는 REST에서 받은 값을 이어서 쓴다', () => {
    const seeded = applyRoomMessage(empty, { type: 'ROOM_STATE', room: room(1, { joinUrl: 'laserops://join/4821' }) });
    expect(applyRoomMessage(seeded, { type: 'ROOM_STATE', room: room(2) }).room?.joinUrl).toBe('laserops://join/4821');
  });

  it('ROOM_CLOSED와 모양이 틀린 메시지', () => {
    expect(applyRoomMessage(empty, { type: 'ROOM_CLOSED', code: '4821' }).closed).toBe(true);
    expect(applyRoomMessage(empty, { type: 'ROOM_STATE', room: { code: 'abc' } })).toBe(empty);
    expect(applyRoomMessage(empty, 'hello')).toBe(empty);
  });

  it('주소 바꾸기', () => {
    expect(webSocketUrl('http://192.168.0.10:8080/')).toBe('ws://192.168.0.10:8080/ws');
    expect(webSocketUrl('https://api.laserops.app')).toBe('wss://api.laserops.app/ws');
  });
});

class FakeSocket implements SocketLike {
  readyState = 0;
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;
  sent: string[] = [];
  constructor(readonly headers: Record<string, string>) {}
  send(data: string) {
    this.sent.push(data);
  }
  closedByClient = false;
  close() {
    this.closedByClient = true;
    this.readyState = 3;
  }
  dropFromServer() {
    this.readyState = 3;
    this.onclose?.({ code: 1006 });
  }
  connectFully() {
    this.readyState = 1;
    this.onopen?.({});
    this.onmessage?.({ data: 'CONNECTED\nheart-beat:0,0\n\n\u0000' });
  }
  deliver(subscriptionIndex: number, body: unknown) {
    this.onmessage?.({ data: `MESSAGE\nsubscription:sub-${subscriptionIndex}\n\n${JSON.stringify(body)}\u0000` });
  }
}

describe('DuelRoomConnection', () => {
  async function setup() {
    const sockets: FakeSocket[] = [];
    const timers: (() => void)[] = [];
    let token = 0;
    const snapshots: DuelRoomSnapshot[] = [];
    const conn = new DuelRoomConnection({
      code: '4821',
      baseUrl: 'http://server:8080',
      getAccessToken: async () => `t${++token}`,
      socketFactory: (_url, headers) => {
        const s = new FakeSocket(headers);
        sockets.push(s);
        return s;
      },
      onChange: (s) => snapshots.push(s),
      schedule: (fn) => timers.push(fn),
      cancel: () => undefined,
    });
    conn.start();
    await Promise.resolve();
    await Promise.resolve();
    return { conn, sockets, timers, snapshots };
  }

  const destinations = (s: FakeSocket) =>
    s.sent.filter((f) => f.startsWith('SUBSCRIBE')).map((f) => /destination:(.*)/.exec(f)?.[1]);

  it('계약 순서대로 구독하고, 받은 방 상태를 알린다', async () => {
    const { conn, sockets } = await setup();
    sockets[0].connectFully();
    expect(sockets[0].headers.Authorization).toBe('Bearer t1');
    expect(destinations(sockets[0])).toEqual(['/user/queue/errors', '/user/queue/room', '/user/queue/match', '/app/rooms/4821/state']);
    sockets[0].deliver(3, { type: 'ROOM_STATE', code: '4821', room: room(3) });
    expect(conn.current.room?.version).toBe(3);
    expect(conn.current.status).toBe('connected');

    sockets[0].deliver(0, { type: 'ERROR', code: 'UNKNOWN_WEAPON', message: '없는 무기입니다' });
    expect(conn.current.lastError?.code).toBe('UNKNOWN_WEAPON');

    expect(conn.setReady(true, 'BASIC')).toBe(true);
    expect(sockets[0].sent.at(-1)).toContain('{"ready":true,"weaponCode":"BASIC"}');
  });

  it('끊기면 새 토큰으로 다시 연결하고 다시 구독한다', async () => {
    const { conn, sockets, timers } = await setup();
    sockets[0].connectFully();
    sockets[0].dropFromServer();
    expect(conn.current.status).toBe('reconnecting');
    timers.shift()?.();
    await Promise.resolve();
    await Promise.resolve();
    sockets[1].connectFully();
    expect(sockets[1].headers.Authorization).toBe('Bearer t2');
    expect(destinations(sockets[1])).toHaveLength(4);
    expect(conn.current.status).toBe('connected');
  });

  it('멈추면 다시 연결하지 않는다', async () => {
    const { conn, sockets, timers } = await setup();
    sockets[0].connectFully();
    conn.stop();
    expect(conn.current.status).toBe('stopped');
    expect(timers).toHaveLength(0);
  });

  it('멈췄다 바로 다시 시작해도 연결은 하나뿐이다', async () => {
    const { conn, sockets } = await setup();
    conn.stop();
    conn.start();
    await Promise.resolve();
    await Promise.resolve();
    sockets.forEach((s) => s.connectFully());
    expect(sockets.filter((s) => !s.closedByClient)).toHaveLength(1);
    expect(conn.current.status).toBe('connected');
  });

  it('REST 응답(seed)은 실시간 상태를 덮지 않고 공유 링크만 가져온다', async () => {
    const { conn, sockets } = await setup();
    sockets[0].connectFully();
    sockets[0].deliver(3, {
      type: 'ROOM_STATE',
      code: '4821',
      room: room(4, { state: 'PLAYING', matchId: 'm-1', players: [{ nickname: '게스트1', isHost: true, isMe: true, ready: true, weaponCode: 'BASIC' }] }),
    });
    const { parseRoom } = jest.requireActual('@/net/roomClient');
    conn.seed(parseRoom({ ...room(4), joinUrl: 'laserops://join/4821' }));
    expect(conn.current.room?.matchId).toBe('m-1');
    expect(conn.current.room?.players[0].weaponCode).toBe('BASIC');
    expect(conn.current.room?.joinUrl).toBe('laserops://join/4821');
  });

  it('다른 방 소식은 버린다', async () => {
    const { conn, sockets } = await setup();
    sockets[0].connectFully();
    sockets[0].deliver(1, { type: 'ROOM_STATE', code: '9999', room: room(9, { code: '9999' }) });
    sockets[0].deliver(1, { type: 'ROOM_CLOSED', code: '9999' });
    expect(conn.current.room).toBeNull();
    expect(conn.current.closed).toBe(false);
  });

  it('연결까지 못 가는 실패가 이어지면 토큰을 버리고 새로 받는다', async () => {
    const invalidated: string[] = [];
    const sockets: FakeSocket[] = [];
    const timers: (() => void)[] = [];
    let n = 0;
    const conn = new DuelRoomConnection({
      code: '4821',
      baseUrl: 'http://s',
      getAccessToken: async () => `t${++n}`,
      invalidateAccessToken: (t) => invalidated.push(t),
      socketFactory: (_u, h) => {
        const s = new FakeSocket(h);
        sockets.push(s);
        return s;
      },
      onChange: () => undefined,
      schedule: (fn) => timers.push(fn),
      cancel: () => undefined,
    });
    conn.start();
    for (let i = 0; i < 3; i++) {
      await Promise.resolve();
      await Promise.resolve();
      sockets.at(-1)!.dropFromServer(); // 401 등으로 연결 전에 끊김
      timers.shift()?.();
    }
    await Promise.resolve();
    await Promise.resolve();
    expect(invalidated.length).toBeGreaterThan(0);
    conn.stop();
  });
});
