import weapons from '../../config/weapons.default.json';
import type { HitConfirmed, ShotInput } from '../../net/protocol';
import { aimAtTargets } from '../aim';
import { GameCore } from '../gameCore';
import { type HitAuthority, LocalHitAuthority } from '../hitAuthority';
import type { CameraPose, Target, WeaponStats } from '../types';

const RIFLE: WeaponStats = { code: 'TEST', name: '테스트', damage: 100, rpm: 600, magazineSize: 3, reloadMs: 1000 };
const INTERVAL_MS = 100; // 600 RPM

/** 원점에서 정면(-z)을 기준으로 오른쪽으로 deg만큼 돌린 카메라 */
function lookRight(deg: number): CameraPose {
  const rad = (deg * Math.PI) / 180;
  return { position: [0, 0, 0], forward: [Math.sin(rad), 0, -Math.cos(rad)] };
}

function enemy(id: string, distance: number, hp = 100): Target {
  return { id, kind: 'DUMMY', position: [0, 0, -distance], radius: 0.3, hp };
}

function setup(targets: Target[], weapon = RIFLE) {
  let shotCount = 0;
  const core = new GameCore(weapon, () => `shot-${++shotCount}`);
  core.connect(
    new LocalHitAuthority(
      (id) => core.getState().targets.find((target) => target.id === id),
      (code) => (code === weapon.code ? weapon : undefined),
    ),
  );
  targets.forEach((target) => core.addTarget(target));
  const shoot = (pose: CameraPose, now: number) =>
    core.fire(aimAtTargets(pose, core.getState().targets), now);
  return { core, shoot };
}

describe('명중 판정', () => {
  test('정면으로 쏘면 명중하고 대상이 사라진다', () => {
    const { core, shoot } = setup([enemy('a', 3)]);
    expect(shoot(lookRight(0), 0)).toBe(true);
    expect(core.getState().targets).toEqual([]);
    expect(core.getState().lastShot).toMatchObject({
      hit: true,
      aim: { targetId: 'a', measurement: { angleDeg: 0, distanceM: 3, personDetected: false } },
    });
  });

  test('각도 밖이면 빗나가고 HP가 그대로다', () => {
    const { core, shoot } = setup([enemy('a', 3)]);
    expect(shoot(lookRight(10), 0)).toBe(true);
    expect(core.getState().targets).toEqual([enemy('a', 3)]);
    expect(core.getState().lastShot?.hit).toBe(false);
    expect(core.getState().lastShot?.aim?.measurement.angleDeg).toBeCloseTo(10);
  });

  test('등 뒤의 대상은 맞지 않는다', () => {
    const { core, shoot } = setup([enemy('a', 3)]);
    shoot(lookRight(180), 0);
    expect(core.getState().targets).toHaveLength(1);
  });

  test('카메라 방향이 없으면(0벡터) 맞지 않는다', () => {
    const { core, shoot } = setup([enemy('a', 3)]);
    shoot({ position: [0, 0, 0], forward: [0, 0, 0] }, 0);
    expect(core.getState().lastShot?.hit).toBe(false);
  });

  // 반지름 0.3m의 허용 각도: 1m 16.7도, 3m 5.71도, 6m 2.86도
  test.each([
    [1, 16, true],
    [1, 17, false],
    [3, 5.6, true],
    [3, 5.8, false],
    [6, 2.8, true],
    [6, 2.9, false],
  ])('거리 %dm에서 %d도 벗어나면 명중 %s', (distance, deg, expected) => {
    const { core, shoot } = setup([enemy('a', distance)]);
    shoot(lookRight(deg), 0);
    expect(core.getState().lastShot?.hit).toBe(expected);
  });

  test('여러 대상이 범위 안이면 가장 가까운 것이 맞는다', () => {
    const { core, shoot } = setup([enemy('far', 5), enemy('near', 2)]);
    shoot(lookRight(0), 0);
    expect(core.getState().targets.map((target) => target.id)).toEqual(['far']);
  });

  test('데미지보다 HP가 많으면 HP만 깎인다', () => {
    const { core, shoot } = setup([enemy('a', 3, 150)]);
    shoot(lookRight(0), 0);
    expect(core.getState().targets).toEqual([enemy('a', 3, 50)]);
  });
});

describe('발사 제한', () => {
  test('연사 속도보다 빠른 발사는 무시한다', () => {
    const { core, shoot } = setup([]);
    expect(shoot(lookRight(0), 1000)).toBe(true);
    expect(shoot(lookRight(0), 1000 + INTERVAL_MS - 1)).toBe(false);
    expect(core.getState()).toMatchObject({ ammo: 2, lastFiredAt: 1000 });
    expect(shoot(lookRight(0), 1000 + INTERVAL_MS)).toBe(true);
    expect(core.getState().ammo).toBe(1);
  });

  test('탄창이 0이면 발사되지 않고 적도 맞지 않는다', () => {
    const { core, shoot } = setup([enemy('a', 3)]);
    for (let i = 0; i < RIFLE.magazineSize; i++) {
      expect(shoot(lookRight(90), i * INTERVAL_MS)).toBe(true);
    }
    expect(core.getState().ammo).toBe(0);
    const last = (RIFLE.magazineSize - 1) * INTERVAL_MS;
    // 다 쓰면 바로 장전: 장전 시간 동안은 못 쏜다
    expect(core.getState().reloadingUntil).toBe(last + RIFLE.reloadMs);
    expect(shoot(lookRight(0), last + RIFLE.reloadMs - 1)).toBe(false);
    expect(core.getState().targets).toHaveLength(1);
    expect(shoot(lookRight(0), last + RIFLE.reloadMs)).toBe(true);
    expect(core.getState().ammo).toBe(RIFLE.magazineSize - 1);
  });

  test('수동 장전: 가득이면 안 되고, 장전 중에는 못 쏜다', () => {
    const { core, shoot } = setup([]);
    expect(core.reload(0)).toBe(false);
    shoot(lookRight(0), 0);
    expect(core.reload(50)).toBe(true);
    expect(core.reload(60)).toBe(false);
    expect(shoot(lookRight(0), 500)).toBe(false);
    core.settleReload(1050);
    expect(core.getState()).toMatchObject({ ammo: RIFLE.magazineSize, reloadingUntil: null });
  });

  test('기본 무기 설정으로 탄창이 채워진다', () => {
    const { core } = setup([], weapons[0]);
    expect(core.getState().ammo).toBe(weapons[0].magazineSize);
  });
});

describe('판정 주체 교체 (1:1 대비)', () => {
  function setupRemote() {
    const sent: ShotInput[] = [];
    let confirm: (hit: HitConfirmed) => void = () => {};
    const authority: HitAuthority = {
      submit: (shot) => sent.push(shot),
      onHit: (listener) => {
        confirm = listener;
        return () => {
          confirm = () => {};
        };
      },
    };
    const core = new GameCore(RIFLE, () => 'shot-1');
    const disconnect = core.connect(authority);
    core.addTarget(enemy('rival', 3));
    return { core, sent, disconnect, confirm: (hit: HitConfirmed) => confirm(hit) };
  }
  const HIT: HitConfirmed = { shotId: 'shot-1', targetId: 'rival', damage: 30, remainingHp: 70 };

  test('확정이 오기 전에는 HP가 그대로고, 오면 remainingHp를 그대로 쓴다', () => {
    const { core, sent, confirm } = setupRemote();
    core.fire({ measurement: { angleDeg: 0, distanceM: 3, personDetected: true } }, 5);
    expect(sent).toEqual([
      {
        shotId: 'shot-1',
        firedAt: 5,
        weaponCode: 'TEST',
        measurement: { angleDeg: 0, distanceM: 3, personDetected: true },
      },
    ]);
    expect(core.getState().targets[0].hp).toBe(100);

    confirm(HIT);
    expect(core.getState().targets[0].hp).toBe(70);
    expect(core.getState().lastShot?.hit).toBe(true);
  });

  test('연결을 끊으면 확정이 와도 반영하지 않는다', () => {
    const { core, disconnect, confirm } = setupRemote();
    disconnect();
    confirm(HIT);
    expect(core.getState().targets[0].hp).toBe(100);
  });
});
