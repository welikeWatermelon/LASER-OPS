import { type GameConfig, parseGameConfig } from '@/game/gameConfig';

import enemies from './enemies.default.json';
import weapons from './weapons.default.json';

/**
 * 서버에도 저장본에도 설정이 없을 때 쓰는 앱 내장 기본값 (version 0).
 * 무기는 서버 최신(v4, P17 권총 17발)과 같게, 적은 서버 첫 설정(v1)의 연습용 적 하나로 둔다.
 * version 0 기록은 랭킹에 오르지 않는다 (서버가 시즌 전으로 판정).
 */
export const DEFAULT_GAME_CONFIG: GameConfig = (() => {
  const config = parseGameConfig({ version: 0, weapons, enemies, stages: [] });
  // 기본값 JSON이 깨졌다면 빌드 때 바로 알아야 한다 (테스트에서 잡힘)
  if (!config) throw new Error('src/config/*.default.json 모양이 계약과 다르다');
  return config;
})();
