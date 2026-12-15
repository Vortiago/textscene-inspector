import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './repoRoot.mjs';

const eslint = new ESLint({ cwd: REPO_ROOT });

async function refused(path, code) {
  const filePath = `${REPO_ROOT}/packages/textscene-core/src/${path}`;
  const [result] = await eslint.lintText(code, { filePath });
  expect(result.fatalErrorCount).toBe(0);
  return result.messages.filter((message) => message.message.includes('jobRunner'));
}

describe('procedural workers', () => {
  it.each([
    ['resources/textures/texture/build.ts', 'const w = new Worker(url);'],
    ['resources/tileset/draw.ts', 'const w = new globalThis.Worker(url);'],
    ['resources/tileset/draw.ts', 'const w = new globalThis.SharedWorker(url);'],
    ['r3f/canvasShader/build.ts', 'const w = new window["Worker"](url);'],
    ['r3f/textureAtlas/build.ts', 'const runner = new WorkerJobRunner({createWorker});'],
    [
      'resources/tileset/draw.ts',
      "import { startBundledWorker as start } from '../../workers/bundledWorker';",
    ],
    [
      'resources/tileset/placement.ts',
      "import * as runner from '../../workers/WorkerJobRunner'; new runner.WorkerJobRunner({createWorker});",
    ],
    [
      'resources/tileset/placement.ts',
      "import * as jobs from '../../workers/resourceJobs'; jobs.resourceJobs(opts.start);",
    ],
    [
      'resources/tileset/placement.ts',
      "import * as packaged from '../../workers/bundledWorker'; packaged.startBundledWorker();",
    ],
    ['r3f/canvasShader/build.ts', 'new runner["WorkerJobRunner"]({createWorker});'],
    ['r3f/canvasShader/build.ts', 'jobs["resourceJobs"](opts.start);'],
  ])('rejects an unmanaged worker in %s', async (path, code) => {
    expect(await refused(path, code)).toHaveLength(1);
  });

  it.each([
    ['resources/tileset/draw.ts', "loader.jobRunner.run('padded-atlas', input, signal);"],
    ['resources/tileset/draw.ts', "import type { WorkerJobRunner } from '../../workers/WorkerJobRunner';"],
    [
      'resources/tileset/placement.ts',
      "import type * as runner from '../../workers/WorkerJobRunner'; type Runner = runner.WorkerJobRunner;",
    ],
    [
      'resources/tileset/placement.ts',
      "import * as jobs from '../../workers/resourceJobs'; jobs.inThreadJobRunner.run('padded-atlas', input);",
    ],
    ['workers/bundledWorker.ts', 'new Worker(url);'],
    ['r3f/renderWorker/start.ts', 'new Worker(url);'],
    ['shaders/compute/worker.ts', 'new Worker(url);'],
  ])('allows managed jobs and independent workers in %s', async (path, code) => {
    expect(await refused(path, code)).toEqual([]);
  });
});
