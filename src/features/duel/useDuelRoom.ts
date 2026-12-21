import { useEffect, useMemo, useState } from 'react';

import { EMPTY_MATCH } from '@/game/duelMatch';

import { sessionManager } from '@/features/session/SessionProvider';
import { API_BASE_URL } from '@/net/apiBaseUrl';
import type { SocketFactory, SocketLike } from '@/net/stomp';

import { DuelRoomConnection, type DuelRoomSnapshot } from './duelRoomConnection';
import { lastRoom } from './lastRoom';
import { roomApi } from './roomApi';

/** React Native WebSocket은 세 번째 인자로 연결 요청 헤더를 받는다 (계약: realtime.md 연결) */
const nativeSocketFactory: SocketFactory = (url, headers) => {
  const NativeWebSocket = WebSocket as unknown as new (u: string, p: string[], o: { headers: Record<string, string> }) => SocketLike;
  return new NativeWebSocket(url, [], { headers });
};

const INITIAL: DuelRoomSnapshot = { status: 'connecting', room: null, closed: false, lastError: null, match: EMPTY_MATCH };

/** 대기실 화면이 떠 있는 동안 실시간 연결을 유지한다 */
export function useDuelRoom(code: string) {
  const [snapshot, setSnapshot] = useState<DuelRoomSnapshot>(INITIAL);

  const connection = useMemo(() => {
    if (!API_BASE_URL) return null;
    return new DuelRoomConnection({
      code,
      baseUrl: API_BASE_URL,
      getAccessToken: () => sessionManager.getAccessToken(),
      invalidateAccessToken: (token) => sessionManager.invalidateAccessToken(token),
      socketFactory: nativeSocketFactory,
      onChange: setSnapshot,
    });
  }, [code]);

  useEffect(() => {
    if (!connection) return;
    void lastRoom.set(code);
    connection.start();
    // 공유 링크는 REST 응답에만 있어서 한 번 받아 둔다
    void roomApi?.find(code).then((result) => {
      if (result.kind === 'ok') connection.seed(result.value);
    });
    return () => connection.stop();
  }, [connection, code]);

  return { snapshot, connection };
}
