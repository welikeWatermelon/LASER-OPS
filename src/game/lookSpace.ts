import type { Vec3 } from './types';

/**
 * 폰 방향 → 카메라가 보는 방향, 그리고 공간의 점 → 화면 좌표 (카메라+자이로 방식, AR 없이).
 * 세계 좌표: x 동쪽, y 북쪽, z 위 (W3C DeviceOrientation과 같음). 거리 단위는 m.
 * React Native를 쓰지 않는다.
 */

const DEG = Math.PI / 180;

/**
 * 기기 회전(Euler, 라디안: alpha=z축, beta=x축, gamma=y축, 순서 Z-X'-Y'')에서
 * 뒷면 카메라가 보는 방향(기기 -z축)을 세계 좌표로. 화면 방향(가로·세로)과 상관없다.
 */
export function forwardFromEuler(alpha: number, beta: number, gamma: number): Vec3 {
  const cA = Math.cos(alpha);
  const sA = Math.sin(alpha);
  const cB = Math.cos(beta);
  const sB = Math.sin(beta);
  const cG = Math.cos(gamma);
  const sG = Math.sin(gamma);
  // R = Rz(alpha)·Rx(beta)·Ry(gamma)의 세 번째 열을 뒤집은 것
  return normalize([-(cG * sA * sB + cA * sG), -(sA * sG - cA * cG * sB), -(cB * cG)]);
}

/** 방향의 수평 각도(북쪽 0, 동쪽 +, 라디안) */
export const headingOf = (v: Vec3) => Math.atan2(v[0], v[1]);

/** 방향의 위아래 각도(수평 0, 위 +, 라디안) */
export const pitchOf = (v: Vec3) => Math.asin(Math.max(-1, Math.min(1, v[2] / (Math.hypot(...v) || 1))));

/** 수평 각도·위아래 각도(라디안) → 단위 방향 */
export function directionOf(heading: number, pitch: number): Vec3 {
  const c = Math.cos(pitch);
  return [c * Math.sin(heading), c * Math.cos(heading), Math.sin(pitch)];
}

export type Projection = {
  /** 화면 좌표 (px). 카메라 뒤쪽이면 의미 없음 */
  x: number;
  y: number;
  /** 카메라 앞 깊이 (m). 0 이하면 뒤쪽 */
  depth: number;
  onScreen: boolean;
  /** 화면 밖일 때 가장자리 화살표 방향 (화면 기준, 라디안. 0 = 오른쪽, π/2 = 아래) */
  edgeAngle: number;
  /** 화면에서의 1m 크기 (px, 이 깊이에서) */
  pxPerMeter: number;
};

/**
 * 공간의 점을 화면에 투영한다. 화면 위쪽은 세계의 위(중력 반대)로 맞춘다 (폰을 기울여도 수평선이 기울지 않게 단순화).
 * @param hfovDeg 화면 가로 시야각 (카메라 화면이 꽉 찬 가로 모드 기준 약 60°)
 */
export function project(point: Vec3, forward: Vec3, width: number, height: number, hfovDeg = 60): Projection {
  const f = normalize(forward);
  // 바로 위나 아래를 보면 오른쪽 방향을 정할 수 없어 북쪽을 임시로 쓴다
  let right = cross(f, [0, 0, 1]);
  if (Math.hypot(...right) < 1e-6) right = [1, 0, 0];
  right = normalize(right);
  const up = cross(right, f);
  const x = dot(point, right);
  const y = dot(point, up);
  const depth = dot(point, f);
  const focal = width / 2 / Math.tan((hfovDeg * DEG) / 2);
  // 뒤쪽이면 화살표는 좌우로만 (바로 뒤를 위·아래로 가리키면 몸을 어느 쪽으로 돌릴지 모른다)
  const edgeAngle = x >= 0 ? 0 : Math.PI;
  if (depth <= 0.05) {
    return { x: NaN, y: NaN, depth, onScreen: false, edgeAngle, pxPerMeter: 0 };
  }
  const sx = width / 2 + (x / depth) * focal;
  const sy = height / 2 - (y / depth) * focal;
  return {
    x: sx,
    y: sy,
    depth,
    onScreen: sx >= 0 && sx <= width && sy >= 0 && sy <= height,
    edgeAngle: Math.atan2(sy - height / 2, sx - width / 2),
    pxPerMeter: focal / depth,
  };
}

/** 각도 차이를 -π~π로 */
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function normalize(v: Vec3): Vec3 {
  const n = Math.hypot(...v);
  return n === 0 ? [0, 1, 0] : [v[0] / n, v[1] / n, v[2] / n];
}

export type Side = '앞' | '왼쪽' | '오른쪽' | '뒤';

/** 공간의 점이 지금 보는 방향 기준 어느 쪽인지 (수평 각도만 본다). 앞 = 화면 가로 시야 안 */
export function sideOf(point: Vec3, forward: Vec3, hfovDeg = 60): Side {
  const d = wrapAngle(headingOf(point) - headingOf(forward));
  const deg = Math.abs((d * 180) / Math.PI);
  if (deg <= hfovDeg / 2) return '앞';
  if (deg >= 135) return '뒤';
  // 동쪽이 +라서 각도가 커지는 쪽이 오른쪽
  return d > 0 ? '오른쪽' : '왼쪽';
}
