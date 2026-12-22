import { describe, expect, it } from 'vitest';
import { countedExportsPlugin } from './countedExportsPlugin.mjs';

const MODULE = '/repo/src/paint.ts';
const TEST = '/repo/src/paint.test.ts';

const pluginFor = (names) =>
  countedExportsPlugin(new Map([[MODULE, { path: 'src/paint.ts', names, tests: new Set([TEST]) }]]));

/** Resolves './paint' as Vite does for `importer`, where the real module is `resolved`. */
const resolveFrom = (importer, resolved = MODULE) =>
  pluginFor(['mix']).resolveId.call({ resolve: async () => ({ id: resolved }) }, './paint', importer, {});

describe('countedExportsPlugin', () => {
  it('gives a test the counted copy of the module it sits beside', async () => {
    expect(await resolveFrom(TEST)).toBe(`${MODULE}?counted-exports`);
  });

  it('leaves the real module to any other importer', async () => {
    expect(await resolveFrom('/repo/src/other.test.ts')).toBeNull();
    expect(await resolveFrom(`${MODULE}?counted-exports`)).toBeNull();
  });

  it('leaves another module of the test alone', async () => {
    expect(await resolveFrom(TEST, '/repo/src/brush.ts')).toBeNull();
  });

  it('keeps a default export the change does not add', () => {
    expect(pluginFor(['mix']).load(`${MODULE}?counted-exports`)).toContain('export default');
  });

  it('counts a default export the change adds, and declares it once', () => {
    const code = pluginFor(['default']).load(`${MODULE}?counted-exports`);

    expect(code).toContain('as default }');
    expect(code).not.toContain('export default');
  });

  it('loads no other module', () => {
    expect(pluginFor(['mix']).load(MODULE)).toBeNull();
  });
});
