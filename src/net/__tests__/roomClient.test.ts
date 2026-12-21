import { describeRoomError, parseRoom } from '../roomClient';

const view = {
  code: '0042',
  mode: 'DUEL',
  state: 'WAITING',
  version: 3,
  maxPlayers: 2,
  players: [
    { nickname: '게스트1', isHost: true, isMe: true, ready: false },
    { nickname: '게스트2', isHost: false, isMe: false, ready: true },
  ],
  settings: { wager: '설거지 일주일', bestOf: 3, roundSeconds: 90, evenFooting: false },
  joinUrl: 'laserops://join/0042',
  expiresAt: '2026-12-21T13:30:00Z',
};

describe('roomClient', () => {
  it('REST RoomView를 읽는다 (0으로 시작하는 코드도 문자열 그대로)', () => {
    const room = parseRoom(view);
    expect(room?.code).toBe('0042');
    expect(room?.players[1]).toEqual({ nickname: '게스트2', isHost: false, isMe: false, ready: true, weaponCode: null });
    expect(room?.joinUrl).toBe('laserops://join/0042');
    expect(room?.matchId).toBeNull();
  });

  it('모양이 틀리면 null', () => {
    expect(parseRoom({ ...view, code: 42 })).toBeNull();
    expect(parseRoom({ ...view, state: 'OPEN' })).toBeNull();
    expect(parseRoom({ ...view, settings: { ...view.settings, bestOf: '3' } })).toBeNull();
  });

  it('오류 코드를 문구로', () => {
    expect(describeRoomError('ROOM_FULL')).toBe('방이 꽉 찼어요');
    expect(describeRoomError(null)).toContain('잠시 후');
  });
});
