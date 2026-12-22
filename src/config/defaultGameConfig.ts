import { type GameConfig, parseGameConfig } from '@/game/gameConfig';

import enemies from './enemies.default.json';
import weapons from './weapons.default.json';

/**
 * 서버에도 저장본에도 설정이 없을 때 쓰는 앱 내장 기본값 (version 0).
 * 서버 첫 설정(v1)과 같은 값으로 맞춰둔다.
 */
export const DEFAULT_GAME_CONFIG: GameConfig = (() => {
  const config = parseGameConfig({ version: 0, weapons, enemies, stages: [] });
  // 기본값 JSON이 깨졌다면 빌드 때 바로 알아야 한다 (테스트에서 잡힘)
  if (!config) throw new Error('src/config/*.default.json 모양이 계약과 다르다');
  return config;
})();
