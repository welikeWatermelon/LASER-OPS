import { type ViroARScene, ViroARSceneNavigator } from '@reactvision/react-viro';
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BattleScene, BattleSceneContext } from '@/ar/BattleScene';
import { readCameraPose } from '@/ar/cameraPose';
import { useGameConfig } from '@/features/config/GameConfigProvider';
import { describeSession, useSession } from '@/features/session/SessionProvider';
import { aimAtTargets } from '@/game/aim';
import type { GameState } from '@/game/gameCore';
import type { ResolvedGameConfig } from '@/store/gameConfigStore';

import { createSingleGame } from './createSingleGame';
import { useEnemySpawner } from './useEnemySpawner';

const INITIAL_SCENE = { scene: BattleScene };

export function SingleGameScreen() {
  const insets = useSafeAreaInsets();
  const liveConfig = useGameConfig();
  // 한 판 동안 쓸 설정을 고정한다 (게임 중에 설정을 다시 받아도 core와 적 스탯이 섞이지 않게)
  const [gameConfig] = useState(() => liveConfig);
  const session = useSession();
  const [core] = useState(() => createSingleGame(gameConfig.config));
  const state = useSyncExternalStore(core.subscribe, core.getState);
  const [floorFound, setFloorFound] = useState(false);
  const sceneRef = useRef<ViroARScene>(null);

  const sceneContext = useMemo(
    () => ({ core, sceneRef, onFloorFound: () => setFloorFound(true) }),
    [core],
  );

  const readPose = useCallback(async () => {
    if (!sceneRef.current) throw new Error('AR 씬이 아직 준비되지 않았다');
    return readCameraPose(sceneRef.current);
  }, []);

  useEnemySpawner(core, gameConfig.config.enemies[0], readPose, floorFound && state.targets.length === 0);

  const handleFire = async () => {
    const firedAt = Date.now();
    if (!core.canFire(firedAt)) return;
    try {
      const pose = await readPose();
      core.fire(aimAtTargets(pose, core.getState().targets), firedAt);
    } catch (error) {
      console.warn('[single] 카메라 방향을 읽지 못해 발사를 취소합니다', error);
    }
  };

  return (
    <View style={styles.screen}>
      <BattleSceneContext.Provider value={sceneContext}>
        <ViroARSceneNavigator initialScene={INITIAL_SCENE} autofocus style={styles.ar} />
      </BattleSceneContext.Provider>

      {floorFound ? (
        <>
          <View style={styles.center} pointerEvents="none">
            <View style={styles.crosshair} />
          </View>
          <Text style={[styles.debug, { top: insets.top + 12, left: insets.left + 12 }]}>
            {debugText(state, gameConfig, describeSession(session.state))}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="발사"
            onPressIn={handleFire}
            style={({ pressed }) => [
              styles.fireButton,
              { right: insets.right + 24, bottom: insets.bottom + 24 },
              pressed && styles.fireButtonPressed,
            ]}
          >
            <Text style={styles.fireLabel}>발사</Text>
          </Pressable>
        </>
      ) : (
        <View style={styles.center} pointerEvents="none">
          <Text style={styles.guide}>폰을 천천히 옆으로 움직여 주세요</Text>
        </View>
      )}
    </View>
  );
}

const SOURCE_LABEL = { server: '서버', cache: '저장본', default: '기본값' } as const;

function debugText(
  { ammo, weapon, lastShot }: GameState,
  { config, source }: ResolvedGameConfig,
  account: string,
): string {
  const lines = [account, `설정 v${config.version} · ${SOURCE_LABEL[source]}`, `탄창 ${ammo}/${weapon.magazineSize}`];
  if (lastShot) {
    const measurement = lastShot.aim?.measurement;
    lines.push(
      `angleDeg ${measurement ? measurement.angleDeg.toFixed(2) : '-'}`,
      `distanceM ${measurement ? measurement.distanceM.toFixed(2) : '-'}`,
      lastShot.hit ? '명중' : '빗나감',
    );
  }
  return lines.join('\n');
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  ar: { flex: 1 },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  crosshair: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#fff',
  },
  guide: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    color: '#fff',
    fontSize: 18,
  },
  debug: {
    position: 'absolute',
    padding: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    color: '#fff',
    fontSize: 13,
  },
  fireButton: {
    position: 'absolute',
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 32, 32, 0.8)',
  },
  fireButtonPressed: { backgroundColor: 'rgba(255, 120, 120, 0.9)' },
  fireLabel: { color: '#fff', fontSize: 20, fontWeight: '700' },
});
