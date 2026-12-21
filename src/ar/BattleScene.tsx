import {
  ViroARScene,
  type ViroAnchor,
  ViroMaterials,
  ViroSphere,
} from '@reactvision/react-viro';
import { createContext, type RefObject, useContext, useSyncExternalStore } from 'react';

import type { GameCore } from '@/game/gameCore';

ViroMaterials.createMaterials({
  enemy: { lightingModel: 'Constant', diffuseColor: '#ff2020' },
});

type BattleSceneContextValue = {
  core: GameCore;
  sceneRef: RefObject<ViroARScene | null>;
  onFloorFound: () => void;
};

/**
 * 씬은 ViroARSceneNavigator가 직접 만들어서 props를 넘길 수 없다.
 * viroAppProps는 네이티브로도 전달되므로 함수·객체는 context로 넘긴다.
 */
export const BattleSceneContext = createContext<BattleSceneContextValue | null>(null);

/** 게임 코어 상태의 대상을 그대로 그리는 AR 씬 */
export function BattleScene() {
  const context = useContext(BattleSceneContext);
  if (!context) throw new Error('BattleScene은 BattleSceneContext 안에서만 쓸 수 있다');
  const { core, sceneRef, onFloorFound } = context;
  const { targets } = useSyncExternalStore(core.subscribe, core.getState);

  const handleAnchorFound = (anchor: ViroAnchor) => {
    if (anchor.type === 'plane') onFloorFound();
  };

  return (
    <ViroARScene
      ref={sceneRef}
      anchorDetectionTypes="planesHorizontal"
      onAnchorFound={handleAnchorFound}
    >
      {targets.map((target) => (
        <ViroSphere
          key={target.id}
          position={[...target.position]}
          radius={target.radius}
          materials={['enemy']}
        />
      ))}
    </ViroARScene>
  );
}
