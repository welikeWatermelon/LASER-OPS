/**
 * 아주 작은 STOMP 1.2 클라이언트 (서버 계약: docs/contracts/realtime.md).
 * 라이브러리(@stomp/stompjs)는 React Native(Hermes)에 없는 TextDecoder가 필요해서 직접 만든다.
 * 쓰는 것만 있다: CONNECT, SUBSCRIBE, UNSUBSCRIBE, SEND, DISCONNECT, 하트비트.
 */

/** 브라우저/React Native WebSocket 중 우리가 쓰는 부분 */
export type SocketLike = {
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string): void;
  close(): void;
};

/** React Native는 세 번째 인자로 헤더를 받는다: new WebSocket(url, [], { headers }) */
export type SocketFactory = (url: string, headers: Record<string, string>) => SocketLike;

export type Frame = { command: string; headers: Record<string, string>; body: string };

const NULL = '\u0000';
const OPEN = 1;

/** STOMP 1.2 헤더 값 풀기: \\n \\c \\r \\\\ */
function unescapeHeader(value: string): string {
  return value.replace(/\\([ncr\\])/g, (_, c: string) => ({ n: '\n', c: ':', r: '\r', '\\': '\\' })[c] ?? c);
}

function escapeHeader(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/:/g, '\\c');
}

export function encodeFrame(command: string, headers: Record<string, string>, body = ''): string {
  const lines = [command, ...Object.entries(headers).map(([k, v]) => `${escapeHeader(k)}:${escapeHeader(v)}`)];
  return `${lines.join('\n')}\n\n${body}${NULL}`;
}

/**
 * 받은 글자들을 프레임으로 나눈다. 한 메시지에 여러 프레임이 오거나, 프레임이 나뉘어 와도 된다.
 * 프레임 사이의 줄바꿈은 하트비트다.
 */
export class FrameReader {
  private buffer = '';

  push(chunk: string): Frame[] {
    this.buffer += chunk;
    const frames: Frame[] = [];
    while (true) {
      // 앞에 붙은 하트비트(빈 줄) 버리기
      this.buffer = this.buffer.replace(/^(\r?\n)+/, '');
      const end = this.buffer.indexOf(NULL);
      if (end < 0) break;
      const raw = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 1);
      const separator = /\r?\n\r?\n/.exec(raw);
      const head = separator ? raw.slice(0, separator.index) : raw;
      const body = separator ? raw.slice(separator.index + separator[0].length) : '';
      const [command, ...headerLines] = head.split(/\r?\n/);
      const headers: Record<string, string> = {};
      for (const line of headerLines) {
        const colon = line.indexOf(':');
        if (colon < 0) continue;
        const key = unescapeHeader(line.slice(0, colon));
        // STOMP 1.2: 같은 헤더가 여러 번 오면 처음 것을 쓴다
        if (!(key in headers)) headers[key] = unescapeHeader(line.slice(colon + 1));
      }
      if (command) frames.push({ command, headers, body });
    }
    return frames;
  }
}

export type StompClientOptions = {
  url: string;
  /** 연결을 여는 HTTP 요청 헤더 (Authorization: Bearer ...) */
  headers: Record<string, string>;
  socketFactory: SocketFactory;
  /** 하트비트 간격. 서버 계약은 2000 */
  heartbeatMs?: number;
  onConnected?: () => void;
  /** 연결이 끊김 (정상 종료 포함). reason은 사람이 읽는 이유 */
  onClosed?: (reason: string) => void;
  /** 서버가 STOMP ERROR 프레임을 보냄 */
  onStompError?: (frame: Frame) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  now?: () => number;
};

type Subscription = { destination: string; onMessage: (body: unknown, frame: Frame) => void };

export class StompClient {
  private socket: SocketLike | null = null;
  private readonly reader = new FrameReader();
  private readonly subscriptions = new Map<string, Subscription>();
  private nextId = 0;
  private connected = false;
  private heartbeatTimer: unknown = null;
  private lastReceivedAt = 0;
  private readonly heartbeatMs: number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private readonly now: () => number;

  constructor(private readonly options: StompClientOptions) {
    this.heartbeatMs = options.heartbeatMs ?? 2000;
    this.setTimer = options.setTimer ?? ((fn, ms) => setInterval(fn, ms));
    this.clearTimer = options.clearTimer ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>));
    this.now = options.now ?? Date.now;
  }

  get isConnected() {
    return this.connected;
  }

  connect() {
    if (this.socket) return;
    const socket = this.options.socketFactory(this.options.url, this.options.headers);
    this.socket = socket;
    socket.onopen = () => {
      const hb = String(this.heartbeatMs);
      socket.send(encodeFrame('CONNECT', { 'accept-version': '1.2', host: 'laserops', 'heart-beat': `${hb},${hb}` }));
    };
    socket.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      this.lastReceivedAt = this.now();
      for (const frame of this.reader.push(event.data)) this.handle(frame);
    };
    socket.onerror = () => {
      // onclose가 이어서 온다
    };
    socket.onclose = (event) => {
      if (this.socket === socket) this.closed(`연결이 끊겼어요 (${event.code ?? '?'})`);
    };
  }

  /** 구독. 돌려준 함수를 부르면 구독을 푼다 */
  subscribe(destination: string, onMessage: (body: unknown, frame: Frame) => void): () => void {
    const id = `sub-${this.nextId++}`;
    this.subscriptions.set(id, { destination, onMessage });
    if (this.connected) this.sendSubscribe(id, destination);
    return () => {
      this.subscriptions.delete(id);
      if (this.connected) this.write(encodeFrame('UNSUBSCRIBE', { id }));
    };
  }

  send(destination: string, body: unknown): boolean {
    if (!this.connected) return false;
    this.write(encodeFrame('SEND', { destination, 'content-type': 'application/json' }, JSON.stringify(body)));
    return true;
  }

  /** 직접 닫는다. 소켓의 close 알림을 기다리지 않고 바로 끝낸다 (끊긴 네트워크에서는 그 알림이 한참 늦게 온다) */
  disconnect() {
    if (this.connected) this.write(encodeFrame('DISCONNECT', {}));
    this.abandon('연결을 닫았어요');
  }

  private handle(frame: Frame) {
    switch (frame.command) {
      case 'CONNECTED':
        this.connected = true;
        this.startHeartbeat(frame.headers['heart-beat']);
        // 연결 전에 등록한 구독을 등록 순서대로 보낸다 (계약의 구독 순서)
        for (const [id, sub] of this.subscriptions) this.sendSubscribe(id, sub.destination);
        this.options.onConnected?.();
        break;
      case 'MESSAGE': {
        const sub = this.subscriptions.get(frame.headers.subscription ?? '');
        if (!sub) return;
        let body: unknown = frame.body;
        try {
          body = JSON.parse(frame.body);
        } catch {
          // JSON이 아니면 글자 그대로
        }
        sub.onMessage(body, frame);
        break;
      }
      case 'ERROR':
        this.options.onStompError?.(frame);
        break;
      default:
        break;
    }
  }

  private sendSubscribe(id: string, destination: string) {
    this.write(encodeFrame('SUBSCRIBE', { id, destination, ack: 'auto' }));
  }

  private startHeartbeat(serverHeader: string | undefined) {
    const [serverSends, serverWants] = (serverHeader ?? '0,0').split(',').map((v) => Number(v) || 0);
    const sendEvery = serverWants > 0 ? Math.max(this.heartbeatMs, serverWants) : 0;
    const expectEvery = serverSends > 0 ? Math.max(this.heartbeatMs, serverSends) : 0;
    if (!sendEvery && !expectEvery) return;
    // 보낼 간격의 절반마다 확인해야 타이머가 조금 늦어도 제때 보낸다
    const tick = Math.min(...[sendEvery, expectEvery].filter((v) => v > 0)) / 2;
    let lastSent = this.now();
    this.heartbeatTimer = this.setTimer(() => {
      const t = this.now();
      if (sendEvery && t - lastSent >= sendEvery) {
        this.write('\n');
        lastSent = t;
      }
      // 서버 신호가 3배 넘게 없으면 끊긴 것으로 본다 (서버도 같은 기준)
      if (expectEvery && t - this.lastReceivedAt > expectEvery * 3) this.abandon('서버 신호가 끊겼어요');
    }, tick);
  }

  private write(data: string) {
    if (this.socket && this.socket.readyState === OPEN) this.socket.send(data);
  }

  /** 소켓을 놓아 버린다: 이벤트를 떼고 닫기를 요청한 뒤, close 알림을 기다리지 않고 바로 끝낸다 */
  private abandon(reason: string) {
    const socket = this.socket;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close();
    } catch {
      // 이미 닫힌 소켓
    }
    this.closed(reason);
  }

  private closed(reason: string) {
    if (this.heartbeatTimer !== null) this.clearTimer(this.heartbeatTimer);
    this.heartbeatTimer = null;
    this.connected = false;
    this.socket = null;
    this.options.onClosed?.(reason);
  }
}
