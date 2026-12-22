import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, normalize, relative } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { REPO_ROOT } from '../../repoRoot.mjs';
import { workspacePackages } from '../../workspace.mjs';

vi.mock('node:child_process', () => ({ spawnSync: vi.fn(() => ({ status: 0 })) }));

const BEFORE_BUILD = 100;
const BUILT_AT = 200;
const AFTER_BUILD = 300;
const UTILS_LOGGER = 'packages/textscene-utils/src/logger.ts';
const CORE_SOURCE = 'packages/textscene-core/src/scene/sceneListeners.ts';
const RENDERER_ENTRY = 'apps/textscene-renderer/src/index.ts';

function writeDatedFile(root, path, time) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, '');
  utimesSync(file, time, time);
}

/** The manifest and one source of each package of this workspace, so its real dependencies apply. */
function copyWorkspace(root) {
  for (const dir of workspacePackages()) {
    const copy = join(root, relative(REPO_ROOT, dir));
    writeDatedFile(copy, 'src/index.ts', BEFORE_BUILD);
    copyFileSync(join(dir, 'package.json'), join(copy, 'package.json'));
  }
}

async function createWebBuildFixture(onTestFinished) {
  const root = mkdtempSync(join(tmpdir(), 'visual-web-build-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  copyWorkspace(root);
  for (const path of [
    'apps/textscene-web/index.html',
    'apps/textscene-web/vite.config.ts',
    'apps/textscene-web/scripts/copy-fixtures.js',
    'scenes/fixtures/example.tscn',
  ]) {
    writeDatedFile(root, path, BEFORE_BUILD);
  }
  writeDatedFile(root, 'apps/textscene-web/dist/index.html', BUILT_AT);

  vi.resetModules();
  vi.doMock('../../repoRoot.mjs', () => ({ REPO_ROOT: root }));
  const { ensureWebBuilt } = await import('./webBuild.mjs');
  return { root, ensureWebBuilt };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('VISUAL_SKIP_BUILD', undefined);
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    throw new Error(`process.exit(${code})`);
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.doUnmock('../../repoRoot.mjs');
});

it('builds the web app once per run, however many sessions start', async ({ onTestFinished }) => {
  const { ensureWebBuilt } = await createWebBuildFixture(onTestFinished);
  ensureWebBuilt('owner', () => {});
  ensureWebBuilt('owner', () => {});
  expect(spawnSync).toHaveBeenCalledTimes(1);
});

it.for([UTILS_LOGGER, CORE_SOURCE, RENDERER_ENTRY])(
  'rejects an older bundle after an edit to %s',
  async (path, { onTestFinished }) => {
    const { root, ensureWebBuilt } = await createWebBuildFixture(onTestFinished);
    vi.stubEnv('VISUAL_SKIP_BUILD', '1');
    writeDatedFile(root, path, AFTER_BUILD);
    expect(() => ensureWebBuilt('owner', () => {})).toThrow('process.exit(1)');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(`dist/ predates ${normalize(path)}`));
  }
);

it.for([
  'packages/textscene-utils/src/logger.test.ts',
  'packages/textscene-utils/src/testing/loggerFixture.ts',
  'apps/textscene-linter/src/index.ts',
])('reuses the bundle after an edit to %s', async (path, { onTestFinished }) => {
  const { root, ensureWebBuilt } = await createWebBuildFixture(onTestFinished);
  vi.stubEnv('VISUAL_SKIP_BUILD', '1');
  writeDatedFile(root, path, AFTER_BUILD);
  ensureWebBuilt('owner', () => {});
  expect(spawnSync).not.toHaveBeenCalled();
});
