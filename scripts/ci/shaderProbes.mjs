#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withoutHookRepository } from '../hookEnvironment.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { ciImageRef, lockedPlaywrightVersion } from './ciImage.mjs';

// CI installs Node after starting its container. Take the pinned tools from the same build inputs.
export function probeImage(dockerfile, lockfile, manifest) {
  const node = dockerfile.match(/^FROM (node:[^\s@]+@sha256:[\da-f]{64}) AS node$/m)?.[1];
  if (!node) throw new Error('Expected a pinned Node image in .github/ci-image/Dockerfile');
  const { packageManager, repository } = manifest;
  if (!/^pnpm@\d+\.\d+\.\d+$/.test(packageManager)) throw new Error('Expected a pinned pnpm in package.json');
  const repo = repository.url.match(/^git\+https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\.git$/)?.[1];
  if (!repo) throw new Error('Expected a GitHub repository in package.json');
  const image = ciImageRef(repo, dockerfile, lockedPlaywrightVersion(lockfile));
  return `FROM docker.io/library/${node} AS node
FROM ${image}
COPY --from=node /usr/local /usr/local
RUN npm install --global --no-audit --no-fund ${packageManager}
WORKDIR /workspace
`;
}

// Include worktree edits and new shaders, never the host install, ignored results or Git directory.
export function archiveSources(root, archive) {
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      'package.json',
      'pnpm-*.yaml',
      'tsconfig.base.json',
      'LICENSE',
      'THIRD-PARTY-NOTICES.md',
      'patches',
      'packages',
      'scripts',
      'apps/*/package.json',
      'examples/*/package.json',
      'apps/textscene-three-godot-shaders',
    ],
    { cwd: root, env: withoutHookRepository(), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  );
  const paths = files.split('\0').filter((name) => name && existsSync(join(root, name)));
  execFileSync('tar', ['-cf', archive, '--no-recursion', '--null', '-T', '-'], {
    cwd: root,
    input: paths.join('\0') + '\0',
  });
}

// The shader package uses Godot's template files. It needs no vendored demo projects.
const CHECK = `
  tar -xf -
  pnpm install --frozen-lockfile --ignore-scripts
  node scripts/godot-templates/install.mjs
  export SHADER_ANSWERS=live
  pnpm godot:probes --check
  pnpm test:shaders:gpu
`;

function main() {
  const runtime = ['podman', 'docker'].find((name) => spawnSync(name, ['--version']).status === 0);
  if (!runtime) throw new Error('Install Podman or Docker to run the shader probes in the CI image');
  const read = (path) => readFileSync(join(REPO_ROOT, path), 'utf8');
  const image = probeImage(
    read('.github/ci-image/Dockerfile'),
    read('pnpm-lock.yaml'),
    JSON.parse(read('package.json'))
  );
  const dir = mkdtempSync(join(tmpdir(), 'shader-ci-'));
  try {
    const id = join(dir, 'image');
    writeFileSync(join(dir, 'Dockerfile'), image);
    execFileSync(runtime, ['build', '--iidfile', id, dir], { stdio: 'inherit' });
    const archive = join(dir, 'sources.tar');
    archiveSources(REPO_ROOT, archive);
    const source = openSync(archive, 'r');
    try {
      const args = [
        'run',
        '--rm',
        '-i',
        '--shm-size=1g',
        readFileSync(id, 'utf8').trim(),
        'bash',
        '-ec',
        CHECK,
      ];
      const result = spawnSync(runtime, args, { stdio: [source, 'inherit', 'inherit'] });
      if (result.error) throw result.error;
      process.exitCode = result.status ?? 1;
    } finally {
      closeSync(source);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
