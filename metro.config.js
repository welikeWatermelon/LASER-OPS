// Metro 설정: 3D 모델(GLB)을 에셋으로 묶는다 (dev/orders/002 ASSET-01)
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('glb', 'gltf');

module.exports = config;
