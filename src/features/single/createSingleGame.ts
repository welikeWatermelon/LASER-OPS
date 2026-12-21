import { randomUUID } from 'expo-crypto';

import type { GameConfig } from '@/game/gameConfig';
import { GameCore } from '@/game/gameCore';
import { LocalHitAuthority } from '@/game/hitAuthority';

/** 싱글: 폰이 명중을 확정하는 게임. 스탯은 고른 게임 설정에서 읽는다 */
export function createSingleGame(config: GameConfig): GameCore {
  const { weapons } = config;
  const core = new GameCore(weapons[0], randomUUID);
  core.connect(
    new LocalHitAuthority(
      (id) => core.getState().targets.find((target) => target.id === id),
      (code) => weapons.find((weapon) => weapon.code === code),
    ),
  );
  return core;
}
