// Metro 설정
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// 3D 모델(GLB)을 에셋으로 묶는다 (dev/orders/002 ASSET-01)
config.resolver.assetExts.push('glb', 'gltf');

// three는 ESM 파일로만 불러온다.
// three 0.18x의 CJS 파일(build/three.cjs)은 첫 줄에서 Node 전용 process.emitWarning을 불러서,
// @react-three/fiber처럼 require('three')로 부르면 iPhone(Hermes)에서 "undefined is not a function"으로 앱이 멈춘다.
// 우리 코드의 import도 같은 파일로 가야 three가 한 벌만 들어간다.
// three는 package.json을 exports에 열어 두지 않아서, require('three')가 가리키는 build 폴더를 기준으로 잡는다
const THREE_ESM = path.join(path.dirname(require.resolve('three')), 'three.module.js');
// expo-gl이 부르는 react-native-reanimated는 일부러 던지는 파일로 바꾼다 (src/gfx/metro/noReanimatedForGl.js 설명 참고).
// 앱의 다른 곳(expo-router 등)이 부르는 reanimated는 그대로다
const NO_REANIMATED_FOR_GL = path.join(__dirname, 'src/gfx/metro/noReanimatedForGl.js');
const isFromExpoGl = (origin) => /[\\/]node_modules[\\/]expo-gl[\\/]/.test(origin ?? '');

const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'three') return { type: 'sourceFile', filePath: THREE_ESM };
  if (moduleName === 'react-native-reanimated' && isFromExpoGl(context.originModulePath)) return { type: 'sourceFile', filePath: NO_REANIMATED_FOR_GL };
  return (resolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
