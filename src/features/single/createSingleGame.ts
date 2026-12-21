import { randomUUID } from 'expo-crypto';

import weapons from '@/config/weapons.default.json';
import { GameCore } from '@/game/gameCore';
import { LocalHitAuthority } from '@/game/hitAuthority';

/** 싱글: 폰이 명중을 확정하는 게임 */
export function createSingleGame(): GameCore {
  const core = new GameCore(weapons[0], randomUUID);
  core.connect(
    new LocalHitAuthority(
      (id) => core.getState().targets.find((target) => target.id === id),
      (code) => weapons.find((weapon) => weapon.code === code),
    ),
  );
  return core;
}
