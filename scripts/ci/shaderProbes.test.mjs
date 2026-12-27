import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { withoutHookRepository } from '../hookEnvironment.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { ciImageRef, lockedPlaywrightVersion } from './ciImage.mjs';
import { archiveSources, probeImage, probeRunArguments, probeRuntimes } from './shaderProbes.mjs';

it('uses only the selected engine when both are installed', () => {
  expect(probeRuntimes()).toEqual(['podman', 'docker']);
  expect(probeRuntimes('docker')).toEqual(['docker']);
  expect(probeRuntimes('podman')).toEqual(['podman']);
  expect(() => probeRuntimes('other')).toThrow(/CONTAINER_ENGINE/);
});

it('caps container memory as well as forwarding the Godot process limit', () => {
  const args = probeRunArguments('image-id', 'cid-file');
  const options = args.slice(0, args.indexOf('image-id'));
  const env = options.filter((_, index) => options[index - 1] === '--env');
  expect(env).toContain('GODOT_PROBE_WORKERS');
  expect(env).toContain('MATERIAL_SWEEP');
  expect(options).toContain('--memory=8g');
  expect(options[options.indexOf('--cidfile') + 1]).toBe('cid-file');
});

it('runs on the CI image for the current Dockerfile and Playwright, using the locked package manager', () => {
  const read = (path) => readFileSync(join(REPO_ROOT, path), 'utf8');
  const manifest = JSON.parse(read('package.json'));
  const dockerfile = read('.github/ci-image/Dockerfile');
  const lockfile = read('pnpm-lock.yaml');
  const recipe = probeImage(dockerfile, lockfile, manifest);
  const images = Array.from(recipe.matchAll(/^FROM\s+(\S+)/gm), (match) => match[1]);
  const expected = ciImageRef('Vortiago/textscene-inspector', dockerfile, lockedPlaywrightVersion(lockfile));
  expect(images.at(-1)).toBe(expected);
  expect(images[0]).toMatch(/^docker\.io\/library\/node:.*@sha256:/);
  expect(recipe.split(/\s+/)).toContain(manifest.packageManager);
  expect(() => probeImage('FROM node:latest AS node', lockfile, manifest)).toThrow(/pinned Node/);
  expect(() => probeImage(dockerfile, lockfile, { ...manifest, packageManager: 'pnpm@latest' })).toThrow(
    /pinned pnpm/
  );
});

it('tests edits and new files, without importing a previous answer or the local install', ({
  onTestFinished,
}) => {
  const root = mkdtempSync(join(tmpdir(), 'probe-archive-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, env: withoutHookRepository() });
  git('init', '--quiet');
  writeFileSync(join(root, '.gitignore'), 'node_modules/\n.godot-answers/\n');
  const tests = 'apps/textscene-three-godot-shaders/tests';
  const write = (path, text) => {
    const file = join(root, path);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, text);
  };
  write('packages/core/shader.ts', 'staged');
  write('scripts/removed.mjs', 'removed');
  git('add', '--', 'packages', 'scripts');
  rmSync(join(root, 'scripts/removed.mjs'));
  write('packages/core/shader.ts', 'edited');
  write(`${tests}/new probe.gdshader`, 'new');
  write(`${tests}/.godot-answers/probes.json`, 'stale');
  write('packages/core/node_modules/pkg/index.js', 'host');
  write('pnpm-lock.yaml', 'lock');
  const archive = join(root, 'workspace.tar');
  archiveSources(root, archive);
  const tar = (...args) => execFileSync('tar', args, { encoding: 'utf8' });
  expect(tar('-tf', archive).trim().split('\n').sort()).toEqual([
    `${tests}/new probe.gdshader`,
    'packages/core/shader.ts',
    'pnpm-lock.yaml',
  ]);
  expect(tar('-xOf', archive, 'packages/core/shader.ts')).toBe('edited');
});
