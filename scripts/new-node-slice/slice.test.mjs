import { execSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { expect, it, onTestFinished, vi } from 'vitest';
import { scaffoldSlice } from './slice.mjs';

vi.mock('node:fs', async (original) => {
  const fs = await original();
  return {
    ...fs,
    existsSync: vi.fn(fs.existsSync),
    mkdirSync: vi.fn(),
    writeFileSync: vi.fn(),
  };
});
vi.mock('node:child_process', () => ({ spawnSync: vi.fn(), execSync: vi.fn() }));

it.each([0, 1, 2])('finishes the scaffold after lint exits with %i', (status) => {
  const previous = process.exitCode;
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  onTestFinished(() => {
    process.exitCode = previous;
    log.mockRestore();
    existsSync.mockReset();
  });
  // The slice and fixture may already exist in this checkout. No writes reach disk.
  existsSync.mockReturnValue(false);
  execSync.mockClear();
  spawnSync.mockReturnValue({ status });
  scaffoldSlice({ typeName: 'RayCast3D', category: 'physics/3d', base: 'node3d', intent: 'transform-only' });
  expect(execSync).toHaveBeenCalledWith('pnpm generate:fixtures', expect.anything());
  expect(log).toHaveBeenLastCalledWith(expect.stringContaining('Next steps'));
  expect(log.mock.calls.at(-1)[0].includes('Fix the fixture lint errors')).toBe(status !== 0);
  expect(process.exitCode).toBe(status || previous);
});
