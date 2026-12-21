import { type DuelMatchView, EMPTY_MATCH } from '@/game/duelMatch';
import type { MatchResultView } from '@/net/matchClient';

/**
 * GET /matches/{id}로 다시 읽은 결과를 결과 화면이 쓰는 모양으로 바꾼다.
 * 경기 중에 끊겨 MATCH_END를 못 받았는데 방은 이미 끝난(FINISHED) 경우에 쓴다.
 */
export function viewFromResult(result: MatchResultView): DuelMatchView {
  const score = { me: result.me.roundsWon, opponent: result.opponent.roundsWon };
  return {
    ...EMPTY_MATCH,
    matchId: result.matchId,
    info: {
      bestOf: result.bestOf,
      roundSeconds: 0,
      playerHp: 0,
      wager: result.wager,
      evenFooting: false,
      me: { nickname: result.me.nickname, weaponCode: result.me.weaponCode },
      opponent: { nickname: result.opponent.nickname, weaponCode: result.opponent.weaponCode },
      weapon: { damage: 0, rpm: 1, magazineSize: 1, reloadMs: 1 },
    },
    score,
    result: {
      type: 'MATCH_END',
      matchId: result.matchId,
      winner: result.winner,
      reason: result.reason,
      score,
      wager: result.wager,
      stats: {
        me: { shots: result.me.shots, hits: result.me.hits },
        opponent: { shots: result.opponent.shots, hits: result.opponent.hits },
      },
    },
    saved: { type: 'MATCH_SAVED', matchId: result.matchId, headToHead: result.headToHead, shareUrl: result.shareUrl },
  };
}
