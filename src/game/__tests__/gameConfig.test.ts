import { DEFAULT_GAME_CONFIG } from '../../config/defaultGameConfig';
import { parseGameConfig } from '../gameConfig';

const weapon = { code: 'BASIC', name: '기본', damage: 100, rpm: 300, magazineSize: 30, reloadMs: 1500 };
const enemy = { code: 'DUMMY', name: '연습용 적', hp: 100, radiusM: 0.3 };
const valid = { version: 1, publishedAt: '2026-12-21T00:00:00Z', weapons: [weapon], enemies: [enemy], stages: [] };

describe('게임 설정 모양 검사', () => {
  test('계약 모양이면 통과하고, 모르는 필드(publishedAt)는 버린다', () => {
    expect(parseGameConfig(valid)).toEqual({ version: 1, weapons: [weapon], enemies: [enemy], stages: [] });
  });

  test('최소 버전보다 낮으면 거절 (서버 응답은 1 이상)', () => {
    expect(parseGameConfig({ ...valid, version: 0 }, 1)).toBeNull();
    expect(parseGameConfig({ ...valid, version: 1 }, 1)?.version).toBe(1);
  });

  test('앱 기본값은 계약 모양을 지키고 version 0이다', () => {
    expect(DEFAULT_GAME_CONFIG.version).toBe(0);
    expect(DEFAULT_GAME_CONFIG.weapons[0]).toEqual(weapon);
    expect(DEFAULT_GAME_CONFIG.enemies[0]).toEqual(enemy);
  });

  test.each([
    ['객체가 아님', 'oops'],
    ['version 없음', { ...valid, version: undefined }],
    ['version 음수', { ...valid, version: -1 }],
    ['version 소수', { ...valid, version: 1.5 }],
    ['stages가 배열이 아님', { ...valid, stages: {} }],
    ['무기 없음', { ...valid, weapons: [] }],
    ['적 없음', { ...valid, enemies: [] }],
    ['무기 필드 빠짐(reloadMs)', { ...valid, weapons: [{ ...weapon, reloadMs: undefined }] }],
    ['rpm 0', { ...valid, weapons: [{ ...weapon, rpm: 0 }] }],
    ['데미지가 문자열', { ...valid, weapons: [{ ...weapon, damage: '100' }] }],
    ['반지름 음수', { ...valid, enemies: [{ ...enemy, radiusM: -0.3 }] }],
    ['코드가 빈 문자열', { ...valid, enemies: [{ ...enemy, code: '' }] }],
    ['여러 무기 중 하나만 이상함', { ...valid, weapons: [weapon, { ...weapon, code: 'X', magazineSize: 0 }] }],
    ['무기 코드 중복', { ...valid, weapons: [weapon, { ...weapon, name: '또 기본' }] }],
    ['적 코드 중복', { ...valid, enemies: [enemy, { ...enemy }] }],
  ])('%s → 통째로 거절', (_, raw) => {
    expect(parseGameConfig(raw)).toBeNull();
  });
});
