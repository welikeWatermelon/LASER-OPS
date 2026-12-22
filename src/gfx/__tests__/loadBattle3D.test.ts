test('3D 파일을 불러오다 실패하면 null (전투 화면은 2D로)', () => {
  jest.isolateModules(() => {
    jest.doMock('../Battle3D', () => {
      throw new TypeError('undefined is not a function');
    });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { loadBattle3D } = require('../loadBattle3D');
    expect(loadBattle3D()).toBeNull();
    // 한 번 실패하면 다시 시도하지 않는다
    expect(loadBattle3D()).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

test('불러오면 Battle3D를 준다', () => {
  jest.isolateModules(() => {
    jest.doMock('../Battle3D', () => ({ Battle3D: () => null }));
    const { loadBattle3D } = require('../loadBattle3D');
    expect(typeof loadBattle3D()?.Battle3D).toBe('function');
  });
});
