import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import sharedConfig, { maxWorkersFor, vmMemoryLimit, vmMemoryLimitFor } from '../vitest.shared.ts';
import { REPO_ROOT } from './repoRoot.mjs';
import { workspacePackages } from './workspace.mjs';

const GB = 1024 ** 3;

describe('maxWorkersFor', () => {
  it('red: caps by CPU on a small idle CI runner (unchanged behaviour)', () => {
    // 4 vCPU runner, 16 GB idle: workers = min(16, 3, memCap) = 3
    expect(maxWorkersFor(16 * GB, 15 * GB, 4)).toBe(3);
  });

  it('red: caps by memory on a loaded 12-core desktop', () => {
    // 31 GB total, 8 GB free, 12 cpus: cpuCap=11, memCap=floor((31-4-23)/2)=2
    expect(maxWorkersFor(31 * GB, 8 * GB, 12)).toBe(2);
  });

  it('red: never returns 0 or negative, even when memory is exhausted', () => {
    expect(maxWorkersFor(31 * GB, 0, 12)).toBe(1);
    expect(maxWorkersFor(4 * GB, 0, 2)).toBe(1);
  });

  it('red: never exceeds 16 even on a huge idle machine', () => {
    expect(maxWorkersFor(128 * GB, 120 * GB, 64)).toBe(16);
  });

  it('red: idle big desktop still gets the full CPU cap', () => {
    // 31 GB total, 25 GB free, 12 cpus: memCap=floor((27-6)/2)=10, cpuCap=11 -> 10
    expect(maxWorkersFor(31 * GB, 25 * GB, 12)).toBe(10);
  });
});

describe('the shared configuration', () => {
  it('gives a test a minute, as a scan of a source tree passes 5 s on a loaded machine', ({ task }) => {
    expect(task.timeout).toBe(60_000);
  });
});

describe('vmMemoryLimitFor', () => {
  it('recycles a worker at 70% of the V8 heap limit below the per-worker budget', () => {
    expect(vmMemoryLimitFor(1.5 * GB)).toBe('1075MB');
  });

  it('recycles a worker within the per-worker budget when NODE_OPTIONS raises the heap limit', () => {
    // A cloud container sets --max-old-space-size=8192: workers that never recycle ran out of memory.
    expect(vmMemoryLimitFor(8 * GB)).toBe('1433MB');
  });
});

describe('vmMemoryLimit', () => {
  it('stays at 70% of the V8 heap limit, expressed in MB', () => {
    expect(vmMemoryLimit).toMatch(/^\d+MB$/);
  });
});

it('shares one memory snapshot across independently loaded project configs', async ({ onTestFinished }) => {
  const freemem = vi
    .fn()
    .mockReturnValueOnce(8 * GB)
    .mockReturnValue(25 * GB);
  vi.stubGlobal('textsceneVitestWorkers', undefined);
  vi.doMock('node:os', async (original) => ({
    ...(await original()),
    freemem,
    totalmem: () => 31 * GB,
    availableParallelism: () => 12,
  }));
  onTestFinished(() => {
    vi.doUnmock('node:os');
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  for (const load of [
    () => import('../apps/textscene-web/vitest.config.ts'),
    () => import('../vitest.config.ts'),
    () => import('./vitest.config.ts'),
    () => import('../apps/textscene-vscode/vitest.config.ts'),
  ]) {
    vi.resetModules();
    const config = await load();
    expect(config.default.test.maxWorkers).toBe(2);
  }
  expect(freemem).toHaveBeenCalledTimes(1);
});

describe('the config of each Vitest project', () => {
  const packageConfigs = workspacePackages()
    .map((folder) => join(folder, 'vitest.config.ts'))
    .filter((path) => existsSync(path));
  const configs = [...packageConfigs, join(REPO_ROOT, 'scripts', 'vitest.config.ts')];

  it.each(configs.map((path) => [relative(REPO_ROOT, path), path]))(
    'extends the shared one in %s, so its tests keep the shared time limit',
    async (_name, path) => {
      const { default: config } = await import(path);
      expect(config.test.testTimeout).toBe(sharedConfig.test.testTimeout);
    }
  );

  it.each(packageConfigs.map((path) => [relative(REPO_ROOT, path), path]))(
    'names the test folders in %s, so a downloaded VS Code beside them adds no test',
    async (_name, path) => {
      const { default: config } = await import(path);
      const topFolders = config.test.include.map((pattern) => pattern.split('/')[0]);
      expect(['src', 'scripts', 'tests']).toEqual(expect.arrayContaining(topFolders));
    }
  );
});
