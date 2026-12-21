import { useEffect, useState } from 'react';

import type { DuelMatchView } from '@/game/duelMatch';
import type { LobbyRoom } from '@/net/roomClient';

import { viewFromResult } from './recoveredResult';
import { matchApi } from './roomApi';

/**
 * 방은 끝났는데(FINISHED) 그 경기의 MATCH_END를 못 받았으면(끊긴 사이에 끝남, 앱을 다시 켬)
 * GET /matches/{id}로 결과를 읽어 결과 화면을 그릴 수 있게 한다.
 */
export function useRecoveredResult(room: LobbyRoom | null, match: DuelMatchView): DuelMatchView | null {
  const matchId = room?.state === 'FINISHED' && room.matchId && match.matchId !== room.matchId ? room.matchId : null;
  const [loaded, setLoaded] = useState<DuelMatchView | null>(null);
  useEffect(() => {
    if (!matchId || !matchApi || loaded?.matchId === matchId) return;
    let cancelled = false;
    void matchApi.result(matchId).then((r) => {
      if (!cancelled && r.kind === 'ok') setLoaded(viewFromResult(r.value));
    });
    return () => {
      cancelled = true;
    };
  }, [matchId, loaded?.matchId]);
  return matchId && loaded?.matchId === matchId ? loaded : null;
}
