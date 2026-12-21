import { DEFAULT_STARS, enemyCount, parseStages, starsFor } from '../storyStages';

const enemies = new Set(['DUMMY', 'TANK']);
const ok = { code: '1-1', chapter: 1, order: 1, name: 'a', waves: [{ enemies: [{ code: 'DUMMY', count: 2 }] }] };

describe('parseStages (서버 StoryStages와 같은 규칙)', () => {
  it('챕터·순서대로 정렬하고, 별 기준이 없거나 null이면 기본값, 1.0도 정수', () => {
    const stages = parseStages(
      [
        { ...ok, code: '2-1', chapter: 2, stars: { minHpRatio: 0.3, minAccuracy: 0.9 } },
        { ...ok, code: '1-2', order: 2.0, stars: null, waves: [{ enemies: [{ code: 'DUMMY', count: 3 }, { code: 'TANK', count: 1 }] }] },
        ok,
      ],
      enemies,
    )!;
    expect(stages.map((s) => s.code)).toEqual(['1-1', '1-2', '2-1']);
    expect(stages[1].stars).toEqual(DEFAULT_STARS);
    expect(stages[2].stars).toEqual({ minHpRatio: 0.3, minAccuracy: 0.9 });
    expect(enemyCount(stages[1])).toBe(4);
  });

  it.each([
    ['배열이 아님', {}],
    ['code 없음', [{ ...ok, code: undefined }]],
    ['code 모양', [{ ...ok, code: '1 1' }]],
    ['chapter 0', [{ ...ok, chapter: 0 }]],
    ['order 소수', [{ ...ok, order: 1.5 }]],
    ['이름 공백', [{ ...ok, name: ' ' }]],
    ['웨이브 없음', [{ ...ok, waves: [] }]],
    ['적 없음', [{ ...ok, waves: [{ enemies: [] }] }]],
    ['모르는 적', [{ ...ok, waves: [{ enemies: [{ code: 'GHOST', count: 1 }] }] }]],
    ['마릿수 0', [{ ...ok, waves: [{ enemies: [{ code: 'DUMMY', count: 0 }] }] }]],
    ['별 기준 범위', [{ ...ok, stars: { minHpRatio: 1.5, minAccuracy: 0.5 } }]],
    ['code 중복', [ok, ok]],
    ['챕터·순서 중복', [ok, { ...ok, code: '1-9' }]],
  ])('%s면 null', (_name, raw) => {
    expect(parseStages(raw, enemies)).toBeNull();
  });

  it('별: 클리어 1 + HP 50% 이상 1 + 명중률 70% 이상 1', () => {
    const [stage] = parseStages([ok], enemies)!;
    expect(starsFor(stage, { cleared: true, hpLeft: 50, maxHp: 100, shots: 10, hits: 7 })).toBe(3);
    expect(starsFor(stage, { cleared: true, hpLeft: 49, maxHp: 100, shots: 10, hits: 7 })).toBe(2);
    expect(starsFor(stage, { cleared: true, hpLeft: 100, maxHp: 100, shots: 0, hits: 0 })).toBe(2);
    expect(starsFor(stage, { cleared: false, hpLeft: 100, maxHp: 100, shots: 10, hits: 10 })).toBe(0);
  });
});

describe('이름 공백 판정 (서버 Kotlin isBlank와 같게)', () => {
  it.each([
    ['정보 분리 문자만', '\u001C\u001F', true],
    ['NBSP만', '\u00A0', true],
    ['BOM만은 공백이 아님', '\uFEFF', false],
    ['보통 이름', '첫 출격', false],
  ])('%s', (_n, name, blank) => {
    const r = parseStages([{ ...ok, name }], enemies);
    expect(r === null).toBe(blank);
  });
});
