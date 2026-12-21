import type { ViroARScene } from '@reactvision/react-viro';

import type { CameraPose } from '@/game/types';

/** 지금 카메라의 위치와 보는 방향을 읽는다 (월드 좌표, m) */
export async function readCameraPose(scene: ViroARScene): Promise<CameraPose> {
  const { position, forward } = await scene.getCameraOrientationAsync();
  // 렌더러가 준비되기 전에는 네이티브가 0으로 채운 값을 준다
  if (forward.every((value) => value === 0)) {
    throw new Error('카메라 방향이 아직 없다');
  }
  return {
    position: [position[0], position[1], position[2]],
    forward: [forward[0], forward[1], forward[2]],
  };
}
