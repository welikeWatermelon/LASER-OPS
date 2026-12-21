import { GameCore } from '../gameCore';
import { LocalHitAuthority } from '../hitAuthority';
import { parseStages } from '../storyStages';
import { MAX_PLAY_MS, StoryRun, WAVE_INTRO_MS } from '../storyRun';

const [stage] = parseStages(
  [{ code: '1-2', chapter: 1, order: 2, name: 'b', waves: [{ enemies: [{ code: 'DUMMY', count: 2 }] }, { enemies: [{ code: 'DUMMY', count: 1 }] }] }],
  new Set(['DUMMY']),
)!;

describe('StoryRun', () => {
  it('웨이브를 다 깨면 클리어, 서버에 낼 결과가 계약 모양', () => {
    const run = new StoryRun(stage, 2, 'BASIC', 1_000);
    expect(run.waveEnemies()).toEqual([{ code: 'DUMMY', count: 2 }]);
    expect(run.waveReadyAt()).toBe(1_000 + WAVE_INTRO_MS);
    run.fired('s1');
    run.hit('s1', true, 5_000);
    run.fired('s2');
    run.fired('s3');
    run.hit('s3', true, 9_000); // 1웨이브 끝 (8초)
    expect(run.current.wave).toBe(1);
    expect(run.current.remainingInWave).toBe(1);
    expect(run.waveReadyAt()).toBe(9_000 + WAVE_INTRO_MS);
    run.damaged(30, 10_000);
    run.fired('s4');
    run.hit('s4', true, 20_000); // 2웨이브 끝 (11초)
    expect(run.current.status).toBe('CLEARED');
    expect(run.localStars()).toBe(3);
    expect(run.result('r1')).toEqual({
      resultId: 'r1', configVersion: 2, stageCode: '1-2', weaponCode: 'BASIC', cleared: true, playMs: 19_000,
      shots: 4, hits: 3, kills: 3, hpLeft: 70, maxHp: 100, waveDurationsMs: [8_000, 11_000],
    });
  });

  it('맞힘이 발사보다 먼저 와도(판정 주체가 동기) 같은 발사로 센다, 클리어 뒤 그 발사도 받는다', () => {
    const run = new StoryRun(stage, 2, 'BASIC', 0);
    run.hit('a', true, 4_000);
    run.fired('a');
    run.hit('b', true, 5_000);
    run.fired('b');
    run.hit('c', true, 9_000);
    run.fired('c');
    expect(run.current).toMatchObject({ status: 'CLEARED', shots: 3, hits: 3, kills: 3 });
    // 끝난 뒤 처음 보는 발사는 세지 않는다
    run.fired('late');
    expect(run.current.shots).toBe(3);
  });

  it('HP가 0이면 실패, 깬 웨이브만 낸다. 끝난 뒤 사건은 무시', () => {
    const run = new StoryRun(stage, 2, 'BASIC', 0);
    expect(run.result('x')).toBeNull();
    run.fired('1');
    run.hit('1', true, 4_000);
    run.fired('2');
    run.hit('2', true, 6_000);
    run.damaged(150, 7_000);
    expect(run.current.status).toBe('FAILED');
    run.fired('3');
    expect(run.current.shots).toBe(2);
    expect(run.result('x')).toMatchObject({ cleared: false, hpLeft: 0, kills: 2, waveDurationsMs: [6_000], playMs: 7_000 });
    expect(run.localStars()).toBe(0);
  });

  it('그만두면 실패, 시계가 뒤로 가도 음수 시간이 없고, 2시간을 넘으면 결과를 내지 않는다', () => {
    const run = new StoryRun(stage, 2, 'BASIC', 10_000);
    run.hit('a', true, 5_000);
    run.hit('b', true, 4_000);
    run.quit(3_000);
    const r = run.result('q')!;
    expect(r.waveDurationsMs.every((d) => d >= 0)).toBe(true);
    expect(r.playMs).toBeGreaterThan(0);

    const long = new StoryRun(stage, 2, 'BASIC', 0);
    long.quit(MAX_PLAY_MS + 1);
    expect(long.result('l')).toBeNull();
  });

  it('GameCore + LocalHitAuthority에 붙여 정상 플레이하면 서버가 받을 숫자가 나온다', () => {
    const weapon = { code: 'BASIC', name: '기본', damage: 100, rpm: 300, magazineSize: 30, reloadMs: 1500 };
    let n = 0;
    const core = new GameCore(weapon, () => `shot-${n++}`);
    const authority = new LocalHitAuthority((id) => core.getState().targets.find((t) => t.id === id), () => weapon);
    core.connect(authority);
    const run = new StoryRun(stage, 2, 'BASIC', 0);
    let now = 0;
    authority.onHit((hit) => run.hit(hit.shotId, hit.remainingHp === 0, now));
    const aimAt = (targetId: string) => ({ targetId, measurement: { angleDeg: 0, distanceM: 3, personDetected: true } });

    for (const [w, count] of [[0, 2], [1, 1]] as const) {
      now = run.waveReadyAt();
      for (let i = 0; i < count; i++) core.addTarget({ id: `e${w}-${i}`, kind: 'DUMMY', position: [0, 0, -3], radius: 0.3, hp: 100 });
      for (let i = 0; i < count; i++) {
        now += 1_000;
        core.fire(null, now); // 빗나감 (대상 없음)
        run.fired(core.getState().lastShot!.shotId);
        now += 1_000;
        expect(core.fire(aimAt(`e${w}-${i}`), now)).toBe(true);
        run.fired(core.getState().lastShot!.shotId);
      }
    }
    expect(run.current).toMatchObject({ status: 'CLEARED', shots: 6, hits: 3, kills: 3 });
    const r = run.result('x')!;
    expect(Math.min(...r.waveDurationsMs)).toBeGreaterThanOrEqual(3_000);
    expect(r.hits).toBeGreaterThanOrEqual(r.kills);
  });
});
