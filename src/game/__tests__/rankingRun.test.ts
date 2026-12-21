import { RankingRun, rankingScore, rankingWaveSize } from '../rankingRun';
import { WAVE_INTRO_MS } from '../storyRun';

describe('RankingRun (무한 웨이브)', () => {
  it('웨이브를 깰 때마다 다음 웨이브, 쓰러지면 끝. 서버에 낼 기록이 계약 모양', () => {
    expect([1, 2, 3, 4, 5].map(rankingWaveSize)).toEqual([3, 3, 4, 4, 5]);
    const run = new RankingRun(2, 'BASIC', 0);
    let n = 0;
    let t = 0;
    for (let w = 1; w <= 2; w++) {
      t = run.waveReadyAt();
      for (let i = 0; i < rankingWaveSize(w); i++) {
        t += 1_000;
        const id = `s${n++}`;
        run.hit(id, true, t); // 맞힘이 발사보다 먼저 와도
        run.fired(id);
      }
    }
    expect(run.current).toMatchObject({ wave: 3, bestWave: 2, kills: 6, shots: 6, status: 'PLAYING' });
    expect(run.result('r')).toBeNull();
    run.damaged(100, t + 5_000);
    expect(run.result('r')).toEqual({
      runId: 'r', configVersion: 2, weaponCode: 'BASIC', bestWave: 2, score: rankingScore(6, 2), playMs: t + 5_000,
      shots: 6, kills: 6, waveDurationsMs: [WAVE_INTRO_MS + 3_000, WAVE_INTRO_MS + 3_000],
    });
  });

  it('그만두면 끝, 끝난 뒤 사건은 무시', () => {
    const run = new RankingRun(0, 'BASIC', 0);
    run.quit(10_000);
    run.fired('late');
    expect(run.result('q')).toMatchObject({ bestWave: 0, shots: 0, playMs: 10_000, waveDurationsMs: [] });
  });

  it('같은 발사로 두 번 처치를 알려도 한 번만 센다', () => {
    const run = new RankingRun(1, 'BASIC', 0);
    run.hit('a', true, 5_000);
    run.hit('a', true, 5_100);
    expect(run.current.kills).toBe(1);
  });
});

describe('개발 서버 판별', () => {
  it.each([
    ['http://192.168.219.107:8080', true],
    ['http://localhost:8080', true],
    ['http://10.0.2.2:8080', true],
    ['http://172.20.1.5:8080', true],
    ['https://api.laserops.app', false],
    ['http://172.40.1.5', false],
    [null, false],
  ])('%s → %s', (url, local) => {
    const { isLocalServer } = require('../../net/apiBaseUrl');
    expect(isLocalServer(url)).toBe(local);
  });
});
