import { randomUUID } from 'expo-crypto';
import { useEffect, useRef } from 'react';

import enemies from '@/config/enemies.default.json';
import type { GameCore } from '@/game/gameCore';
import { nextSpawnYaw, spawnPosition, yawOf } from '@/game/spawn';
import type { CameraPose } from '@/game/types';

const SPAWN_DISTANCE_M = 3;
const RESPAWN_DELAY_MS = 2000;
const POSE_RETRY_MS = 500;

/** 적이 없으면 하나 만든다. 처음엔 카메라 앞, 그다음부터는 2초 뒤 다른 방향 */
export function useEnemySpawner(
  core: GameCore,
  readPose: () => Promise<CameraPose>,
  needsEnemy: boolean,
) {
  const lastYaw = useRef<number | null>(null);

  useEffect(() => {
    if (!needsEnemy) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const spawn = async () => {
      try {
        const pose = await readPose();
        if (cancelled) return;
        const yaw = lastYaw.current === null ? yawOf(pose) : nextSpawnYaw(lastYaw.current);
        lastYaw.current = yaw;
        const enemy = enemies[0];
        core.addTarget({
          id: randomUUID(),
          kind: enemy.code,
          position: spawnPosition(pose.position, yaw, SPAWN_DISTANCE_M),
          radius: enemy.radiusM,
          hp: enemy.hp,
        });
      } catch (error) {
        console.warn('[single] 카메라 위치를 읽지 못해 적 생성을 다시 시도합니다', error);
        if (!cancelled) timer = setTimeout(spawn, POSE_RETRY_MS);
      }
    };

    timer = setTimeout(spawn, lastYaw.current === null ? 0 : RESPAWN_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [core, readPose, needsEnemy]);
}
