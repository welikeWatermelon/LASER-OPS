import { encodeFrame, FrameReader, type SocketLike, StompClient } from '../stomp';

class FakeSocket implements SocketLike {
  readyState = 0;
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;
  sent: string[] = [];
  closed = false;

  send(data: string) {
    this.sent.push(data);
  }

  /** 실제 소켓처럼 close 알림은 나중에 온다 (끊긴 네트워크에서는 한참 늦다). 테스트가 fireClose로 보낸다 */
  close() {
    this.closed = true;
    this.readyState = 3;
  }

  fireClose(code = 1006) {
    this.onclose?.({ code });
  }

  open() {
    this.readyState = 1;
    this.onopen?.({});
  }

  receive(data: string) {
    this.onmessage?.({ data });
  }
}

const commands = (socket: FakeSocket) => socket.sent.filter((s) => s !== '\n').map((s) => s.split('\n')[0]);

describe('FrameReader', () => {
  it('여러 프레임, 나뉘어 온 프레임, 하트비트, 헤더 풀기', () => {
    const reader = new FrameReader();
    const one = encodeFrame('MESSAGE', { destination: '/user/queue/room', subscription: 'sub-0' }, '{"a":1}');
    const two = 'MESSAGE\nsubscription:sub-1\nmessage:a\\cb\n\nhello\u0000';
    expect(reader.push('\n\n' + one.slice(0, 10))).toEqual([]);
    const frames = reader.push(one.slice(10) + '\n' + two);
    expect(frames).toHaveLength(2);
    expect(frames[0]).toEqual({ command: 'MESSAGE', headers: { destination: '/user/queue/room', subscription: 'sub-0' }, body: '{"a":1}' });
    expect(frames[1].headers.message).toBe('a:b');
    expect(frames[1].body).toBe('hello');
  });

  it('본문 안의 빈 줄은 본문이다', () => {
    const [frame] = new FrameReader().push('MESSAGE\nx:1\n\nline1\n\nline2\u0000');
    expect(frame.body).toBe('line1\n\nline2');
  });
});

describe('StompClient', () => {
  function setup() {
    const socket = new FakeSocket();
    const timers: (() => void)[] = [];
    let now = 0;
    const events: string[] = [];
    const client = new StompClient({
      url: 'ws://server/ws',
      headers: { Authorization: 'Bearer t' },
      socketFactory: (url, headers) => {
        events.push(`open ${url} ${headers.Authorization}`);
        return socket;
      },
      onConnected: () => events.push('connected'),
      onClosed: (reason) => events.push(`closed ${reason}`),
      onStompError: (f) => events.push(`error ${f.headers.message}`),
      setTimer: (fn) => {
        timers.push(fn);
        return timers.length;
      },
      clearTimer: () => undefined,
      now: () => now,
    });
    return { socket, client, events, timers, tick: (ms: number) => { now += ms; timers.forEach((t) => t()); } };
  }

  it('연결 전에 한 구독은 CONNECTED 뒤 등록 순서대로 보내고, 메시지를 JSON으로 넘긴다', () => {
    const { socket, client, events } = setup();
    const got: unknown[] = [];
    client.subscribe('/user/queue/errors', () => undefined);
    client.subscribe('/user/queue/room', (body) => got.push(body));
    client.connect();
    socket.open();
    expect(socket.sent[0]).toContain('CONNECT\naccept-version:1.2');
    expect(socket.sent[0]).toContain('heart-beat:2000,2000');

    socket.receive('CONNECTED\nversion:1.2\nheart-beat:2000,2000\n\n\u0000');
    expect(events).toEqual(['open ws://server/ws Bearer t', 'connected']);
    expect(socket.sent.slice(1).map((s) => /destination:(.*)/.exec(s)?.[1])).toEqual(['/user/queue/errors', '/user/queue/room']);

    socket.receive('MESSAGE\nsubscription:sub-1\ndestination:/user/queue/room\n\n{"type":"ROOM_STATE"}\u0000');
    expect(got).toEqual([{ type: 'ROOM_STATE' }]);

    expect(client.send('/app/rooms/1234/ready', { ready: true })).toBe(true);
    expect(socket.sent.at(-1)).toBe('SEND\ndestination:/app/rooms/1234/ready\ncontent-type:application/json\n\n{"ready":true}\u0000');
  });

  it('연결 전에는 보내지 않고, 구독을 풀면 UNSUBSCRIBE', () => {
    const { socket, client } = setup();
    expect(client.send('/app/x', {})).toBe(false);
    client.connect();
    socket.open();
    socket.receive('CONNECTED\nheart-beat:0,0\n\n\u0000');
    const off = client.subscribe('/user/queue/match', () => undefined);
    off();
    expect(commands(socket)).toEqual(['CONNECT', 'SUBSCRIBE', 'UNSUBSCRIBE']);
  });

  it('하트비트를 보내고, 서버 신호가 3배 넘게 없으면 연결을 닫는다', () => {
    const { socket, client, events, tick } = setup();
    client.connect();
    socket.open();
    socket.receive('CONNECTED\nheart-beat:2000,2000\n\n\u0000');
    tick(2000);
    expect(socket.sent.at(-1)).toBe('\n');
    tick(2000);
    tick(2001);
    expect(socket.closed).toBe(true);
    expect(events.at(-1)).toBe('closed 서버 신호가 끊겼어요');
    expect(client.isConnected).toBe(false);
  });

  it('ERROR 프레임을 알리고, 직접 닫으면 그 이유로 알린다', () => {
    const { socket, client, events } = setup();
    client.connect();
    socket.open();
    socket.receive('ERROR\nmessage:bad\n\n\u0000');
    expect(events).toContain('error bad');
    client.disconnect();
    expect(events.at(-1)).toBe('closed 연결을 닫았어요');
  });

  it('서버 쪽에서 끊기면 close 알림으로 끝나고, 직접 닫으면 알림을 기다리지 않는다', () => {
    const { socket, client, events } = setup();
    client.connect();
    socket.open();
    socket.receive('CONNECTED\nheart-beat:0,0\n\n\u0000');
    socket.fireClose(1006);
    expect(events.at(-1)).toBe('closed 연결이 끊겼어요 (1006)');
  });
});
