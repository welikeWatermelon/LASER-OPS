const path = require('node:path');

const config = require('../../metro.config.js');

const root = path.join(__dirname, '..', '..');
const passThrough = (context, moduleName) => ({ type: 'passed', moduleName });
const resolve = (moduleName, origin) => config.resolver.resolveRequest({ originModulePath: origin, resolveRequest: passThrough }, moduleName, 'ios');

test('three는 어디서 불러도 ESM 파일 (iPhone에서 CJS 파일이 멈춤)', () => {
  const r = resolve('three', path.join(root, 'node_modules/@react-three/fiber/dist/events.cjs.dev.js'));
  expect(r.filePath).toMatch(/three[\\/]build[\\/]three\.module\.js$/);
});

test('expo-gl이 부르는 reanimated만 던지는 파일로 (expo-gl은 worklet 없이 간다), 다른 곳은 그대로', () => {
  const fromGl = resolve('react-native-reanimated', path.join(root, 'node_modules/expo-gl/build/GLWorkletContextManager.js'));
  expect(fromGl.filePath).toMatch(/noReanimatedForGl\.js$/);
  expect(() => require(fromGl.filePath)).toThrow('reanimated');
  // Windows 경로도
  expect(resolve('react-native-reanimated', 'C:\\projects\\LASER\\LASER-OPS\\node_modules\\expo-gl\\build\\GLWorkletContextManager.js').filePath).toMatch(
    /noReanimatedForGl\.js$/,
  );
  expect(resolve('react-native-reanimated', path.join(root, 'node_modules/expo-router/build/index.js'))).toEqual({
    type: 'passed',
    moduleName: 'react-native-reanimated',
  });
  expect(resolve('react', path.join(root, 'node_modules/expo-gl/build/GLView.js'))).toEqual({ type: 'passed', moduleName: 'react' });
});
