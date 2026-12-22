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

/** 모델을 판정 구(지름 2r)에 맞추는 값: 가장 긴 변 = 1, 가운데 = 원점 (r을 곱해서 쓴다) */
export type ModelFit = { scale: number; offset: THREE.Vector3 };

export function fitOf(scene: THREE.Object3D): ModelFit {
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const scale = 1 / Math.max(1e-3, size.x, size.y, size.z);
  return { scale, offset: box.getCenter(new THREE.Vector3()).multiplyScalar(-scale) };
}

/**
 * 모델을 세계(위 +z)에 세우는 껍데기를 만든다: 바깥(위치·방향, 매 프레임 바꿈) → 세우기(+90° X) → 크기·가운데 → 모델.
 * glTF 모델은 위 +Y, 앞 -Z라서 세운 뒤 앞은 세계 +y가 된다 (enemyRig.yawToFace 참고)
 */
export function mountModel(object: THREE.Object3D, fit: ModelFit, radius: number): THREE.Group {
  const outer = new THREE.Group();
  // 방향(z) 다음에 자기 기준으로 기울게 (잔해가 적이 있는 방향과 상관없이 뒤로 넘어가게)
  outer.rotation.order = 'ZXY';
  const upright = new THREE.Group();
  upright.rotation.x = Math.PI / 2;
  const sized = new THREE.Group();
  sized.scale.setScalar(fit.scale * radius * 2);
  sized.position.copy(fit.offset).multiplyScalar(radius * 2);
  sized.add(object);
  upright.add(sized);
  outer.add(upright);
  return outer;
}

/** 가로 시야각 → three 카메라의 세로 시야각 (도) */
export function verticalFovDeg(hfovDeg: number, width: number, height: number) {
  const h = (hfovDeg * Math.PI) / 180;
  return (2 * Math.atan(Math.tan(h / 2) * (height / Math.max(1, width))) * 180) / Math.PI;
}

/**
 * 적 세계 카메라를 2D 표시(lookSpace.project)와 똑같이 맞춘다: 원점에서 forward를 보고, 위는 세계 +z,
 * 가로 시야각 hfov. 그래야 3D 적과 HP 막대·조준 꺾쇠·조준점이 같은 자리에 온다
 */
export function aimWorldCamera(cam: THREE.PerspectiveCamera, forward: readonly [number, number, number], hfovDeg: number, width: number, height: number) {
  cam.up.set(0, 0, 1);
  cam.fov = verticalFovDeg(hfovDeg, width, height);
  cam.aspect = width / Math.max(1, height);
  cam.position.set(0, 0, 0);
  cam.lookAt(forward[0], forward[1], forward[2]);
  cam.updateProjectionMatrix();
}

/**
 * 게임 시계로 잰 프레임 사이 시간(초)을 돌려주는 함수를 만든다. 일시정지하면 0이라 애니메이션도 멈춘다.
 * 처음 한 번은 0. 프레임이 오래 끊겼다 와도 한 번에 0.25초까지만 넘긴다 (느린 기기에서 장전 클립이 코어보다 늦지 않을 만큼)
 */
export function gameDelta(clock: () => number): () => number {
  let last: number | null = null;
  return () => {
    const now = clock();
    const dt = last === null ? 0 : Math.max(0, Math.min(0.25, (now - last) / 1000));
    last = now;
    return dt;
  };
}
