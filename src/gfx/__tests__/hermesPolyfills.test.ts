import { installHermesPolyfills } from '../hermesPolyfills';

test('Hermes처럼 FinalizationRegistry가 없으면 빈 것으로 채우고, 있으면 그대로 둔다', () => {
  const g = globalThis as { FinalizationRegistry?: unknown };
  const real = g.FinalizationRegistry;
  try {
    delete g.FinalizationRegistry;
    installHermesPolyfills();
    const Registry = g.FinalizationRegistry as new (cb: () => void) => { register(o: object, v: unknown): void; unregister(t: object): boolean };
    const r = new Registry(() => {});
    expect(() => r.register({}, 1)).not.toThrow();
    expect(r.unregister({})).toBe(false);
  } finally {
    g.FinalizationRegistry = real;
  }
  installHermesPolyfills();
  expect(g.FinalizationRegistry).toBe(real);
});
