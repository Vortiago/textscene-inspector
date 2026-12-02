import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { ensureWebBuilt } from './webBuild.mjs';

vi.mock('node:child_process', () => ({ spawnSync: vi.fn(() => ({ status: 0 })) }));
vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal()),
  existsSync: () => true,
  statSync: () => ({ mtimeMs: 1 }),
}));
vi.mock('../../newestMtime.mjs', () => ({ newestMtime: () => ({ at: 0, file: '', failed: false }) }));

beforeEach(() => vi.stubEnv('VISUAL_SKIP_BUILD', undefined));
afterEach(() => vi.unstubAllEnvs());

it('builds the web app once per run, however many sessions start', () => {
  ensureWebBuilt('owner', () => {});
  ensureWebBuilt('owner', () => {});
  expect(spawnSync).toHaveBeenCalledTimes(1);
});
