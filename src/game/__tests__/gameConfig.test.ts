import { DEFAULT_GAME_CONFIG } from '../../config/defaultGameConfig';
import { behaviorOf } from '../enemyBehavior';
import { parseGameConfig, stageEnemyNames } from '../gameConfig';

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
    // 무기는 서버 최신(v4)과 같은 P17 권총 17발 (2026-12-22 결정)
    expect(DEFAULT_GAME_CONFIG.weapons).toEqual([{ code: 'P17', name: 'P17 권총', damage: 100, rpm: 300, magazineSize: 17, reloadMs: 1500 }]);
    expect(DEFAULT_GAME_CONFIG.enemies[0]).toEqual(enemy);
  });

  test('설정 v3 모양(적 행동 값·랭킹 비율·브리핑)을 읽는다', () => {
    const boss = { code: 'BOSS', name: '지휘 기체', hp: 2000, radiusM: 0.8, points: 3000, role: 'BOSS', speedMps: 0.08, stopDistanceM: 3, attackEveryMs: 2500, attackDamage: 20, attackWarnMs: 1000, rankingWeight: 0 };
    const stage = { code: '1-5', chapter: 1, order: 5, name: '지휘 기체', briefing: '격추하라', waves: [{ enemies: [{ code: 'BOSS', count: 1 }] }] };
    const parsed = parseGameConfig({ ...valid, version: 3, enemies: [enemy, boss], stages: [stage] })!;
    expect(parsed.enemies[1]).toEqual(boss);
    expect(parsed.stages[0].briefing).toBe('격추하라');
    expect(stageEnemyNames(parsed.stages[0], parsed)).toBe('지휘 기체');
  });

  test('행동 값이 없으면 기본값 (서버 EnemyStat 기본값과 같음)', () => {
    expect(behaviorOf(enemy)).toEqual({ role: 'DRONE', speedMps: 0.22, stopDistanceM: 2, attackEveryMs: 3000, attackDamage: 10, attackWarnMs: 700 });
    expect(behaviorOf({ ...enemy, role: 'CHARGER', speedMps: 0.9 })).toMatchObject({ role: 'CHARGER', speedMps: 0.9, stopDistanceM: 2 });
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
    ['적 코드 소문자', { ...valid, enemies: [{ ...enemy, code: 'dummy' }] }],
    ['점수 0', { ...valid, enemies: [{ ...enemy, points: 0 }] }],
    ['모르는 역할', { ...valid, enemies: [{ ...enemy, role: 'NINJA' }] }],
    ['역할 null', { ...valid, enemies: [{ ...enemy, role: null }] }],
    ['속도 0', { ...valid, enemies: [{ ...enemy, speedMps: 0 }] }],
    ['멈추는 거리 6m', { ...valid, enemies: [{ ...enemy, stopDistanceM: 6 }] }],
    ['공격 간격 소수', { ...valid, enemies: [{ ...enemy, attackEveryMs: 3000.5 }] }],
    ['피해 101', { ...valid, enemies: [{ ...enemy, attackDamage: 101 }] }],
    ['경고가 간격보다 김', { ...valid, enemies: [{ ...enemy, attackEveryMs: 1000, attackWarnMs: 1001 }] }],
    ['랭킹에 나올 적 없음', { ...valid, enemies: [{ ...enemy, rankingWeight: 0 }] }],
    ['브리핑이 숫자', { ...valid, enemies: [enemy], stages: [{ code: '1-1', chapter: 1, order: 1, name: 'a', briefing: 3, waves: [{ enemies: [{ code: 'DUMMY', count: 1 }] }] }] }],
    ['브리핑 301자', { ...valid, stages: [{ code: '1-1', chapter: 1, order: 1, name: 'a', briefing: '가'.repeat(301), waves: [{ enemies: [{ code: 'DUMMY', count: 1 }] }] }] }],
  ])('%s → 통째로 거절', (_, raw) => {
    expect(parseGameConfig(raw)).toBeNull();
  });
});
