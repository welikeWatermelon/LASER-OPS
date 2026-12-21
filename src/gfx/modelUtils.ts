import * as THREE from 'three';

/** AimIn 끝 프레임에서 맨 위 노드들이 움직인 위치 차이 (없으면 0) */
export function aimOffsetOf(scene: THREE.Object3D, aimIn: THREE.AnimationClip | undefined): THREE.Vector3 {
  const offset = new THREE.Vector3();
  if (!aimIn) return offset;
  const tops = scene.children;
  const rest = tops.map((o) => o.position.clone());
  const mixer = new THREE.AnimationMixer(scene);
  const action = mixer.clipAction(aimIn);
  // 반복 재생이면 끝 시각에서 첫 프레임으로 돌아가 차이가 0이 된다
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  mixer.setTime(aimIn.duration);
  tops.forEach((o, i) => {
    const d = o.position.clone().sub(rest[i]);
    if (d.lengthSq() > offset.lengthSq()) offset.copy(d);
  });
  action.stop();
  mixer.uncacheRoot(scene);
  tops.forEach((o, i) => o.position.copy(rest[i]));
  return offset;
}
