import type { HitMessage, MatchStartMessage, ShotInput } from '../../net/protocol';
import { EMPTY_MATCH, phaseAt, reduceMatch, toServerTime } from '../duelMatch';
import { ServerHitAuthority } from '../hitAuthority';

const start: MatchStartMessage = {
  type: 'MATCH_START',
  matchId: 'm1',
  code: '4821',
  bestOf: 3,
  roundSeconds: 90,
  playerHp: 100,
  wager: '설거지',
  evenFooting: false,
  me: { nickname: '나', weaponCode: 'BASIC' },
  opponent: { nickname: '상대', weaponCode: 'BASIC' },
  weapon: { damage: 40, rpm: 300, magazineSize: 30, reloadMs: 1500 },
};

describe('reduceMatch', () => {
  it('시작 → 판 시작(시계 차이 반영) → 명중 → 판 끝 → 경기 끝', () => {
    let v = reduceMatch(EMPTY_MATCH, start, 1000);
    expect(v.hp).toEqual({ me: 100, opponent: 100 });
    expect(phaseAt(v, 1000)).toBe('WAITING');

    // 서버 시계가 앱보다 5초 빠르다
    v = reduceMatch(v, { type: 'ROUND_START', matchId: 'm1', round: 1, serverTime: 10_000, startsAt: 13_000, endsAt: 103_000, hp: { me: 100, opponent: 100 }, score: { me: 0, opponent: 0 } }, 5_000);
    expect(v.clockOffsetMs).toBe(5_000);
    expect(v.startsAt).toBe(8_000);
    expect(phaseAt(v, 7_999)).toBe('COUNTDOWN');
    expect(phaseAt(v, 8_000)).toBe('LIVE');
    expect(toServerTime(v, 8_500)).toBe(13_500);

    v = reduceMatch(v, { type: 'HIT', matchId: 'm1', round: 1, shotId: 's', target: 'OPPONENT', damage: 40, remainingHp: 60 }, 9_000);
    v = reduceMatch(v, { type: 'HIT', matchId: 'm1', round: 1, shotId: 't', target: 'ME', damage: 40, remainingHp: 60 }, 9_100);
    expect(v.hp).toEqual({ me: 60, opponent: 60 });

    v = reduceMatch(v, { type: 'ROUND_END', matchId: 'm1', round: 1, winner: 'ME', reason: 'KO', score: { me: 1, opponent: 0 } }, 9_500);
    expect(phaseAt(v, 9_500)).toBe('BREAK');
    expect(v.score.me).toBe(1);

    v = reduceMatch(v, { type: 'MATCH_END', matchId: 'm1', winner: 'ME', reason: 'KO', score: { me: 2, opponent: 0 }, wager: '설거지', stats: { me: { shots: 5, hits: 2 }, opponent: { shots: 3, hits: 1 } } }, 20_000);
    expect(phaseAt(v, 20_000)).toBe('FINISHED');
    expect(v.result?.winner).toBe('ME');
  });

  it('다른 경기·지난 판 메시지는 버리고, 끊김·재연결을 반영한다', () => {
    let v = reduceMatch(EMPTY_MATCH, start, 0);
    v = reduceMatch(v, { type: 'ROUND_START', matchId: 'm1', round: 2, serverTime: 0, startsAt: 0, endsAt: 1, hp: { me: 100, opponent: 100 }, score: { me: 1, opponent: 0 } }, 0);
    expect(reduceMatch(v, { type: 'HIT', matchId: 'other', round: 2, shotId: 'x', target: 'ME', damage: 1, remainingHp: 1 }, 0)).toBe(v);
    expect(reduceMatch(v, { type: 'HIT', matchId: 'm1', round: 1, shotId: 'x', target: 'ME', damage: 1, remainingHp: 1 }, 0)).toBe(v);

    v = reduceMatch(v, { type: 'OPPONENT_DISCONNECTED', matchId: 'm1', graceMs: 10_000, lossAt: 10_000 }, 0);
    expect(v.opponentConnected).toBe(false);
    expect(v.opponentLossAt).toBe(10_000);
    v = reduceMatch(v, { type: 'OPPONENT_RECONNECTED', matchId: 'm1', graceMs: null, lossAt: null }, 0);
    expect(v.opponentConnected).toBe(true);
  });

  it('다시 연결하면 MATCH_STATE로 화면을 통째로 맞춘다', () => {
    const v = reduceMatch(
      EMPTY_MATCH,
      { ...start, type: 'MATCH_STATE', phase: 'LIVE', round: 2, serverTime: 50_000, startsAt: 40_000, endsAt: 130_000, nextRoundAt: null, hp: { me: 60, opponent: 100 }, score: { me: 1, opponent: 0 }, opponentConnected: true, opponentLossAt: null },
      45_000,
    );
    expect(v.matchId).toBe('m1');
    expect(v.info?.weapon.damage).toBe(40);
    expect(phaseAt(v, 45_000)).toBe('LIVE');
    expect(v.hp.me).toBe(60);
  });
});

describe('ServerHitAuthority', () => {
  it('발사는 서버 시각으로 바꿔 targetId 없이 보내고, HIT을 HitConfirmed로 넘긴다', () => {
    const sent: unknown[] = [];
    const authority = new ServerHitAuthority((shot) => (sent.push(shot), true), (t) => t + 5000);
    const shot: ShotInput = { shotId: 's1', firedAt: 1000, weaponCode: 'BASIC', measurement: { angleDeg: 2, distanceM: 4, personDetected: true }, targetId: 'x' };
    authority.submit(shot);
    expect(sent).toEqual([{ shotId: 's1', firedAt: 6000, weaponCode: 'BASIC', measurement: { angleDeg: 2, distanceM: 4, personDetected: true } }]);

    const hits: unknown[] = [];
    authority.onHit((h) => hits.push(h));
    const hit: HitMessage = { type: 'HIT', matchId: 'm', round: 1, shotId: 's1', target: 'OPPONENT', damage: 40, remainingHp: 60 };
    authority.receive(hit);
    expect(hits).toEqual([{ shotId: 's1', targetId: 'opponent', damage: 40, remainingHp: 60 }]);
  });
});
