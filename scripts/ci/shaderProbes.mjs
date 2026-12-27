#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withoutHookRepository } from '../hookEnvironment.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { onHarnessExit } from '../visual/preview/onHarnessExit.mjs';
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
  tar --no-same-owner -xf -
  pnpm install --frozen-lockfile --ignore-scripts
  node scripts/godot-templates/install.mjs
  export SHADER_ANSWERS=live
  pnpm godot:probes --check
  pnpm test:shaders:gpu
`;

// A shell running as PID 1 can ignore a forwarded interrupt. The runtime writes its full container ID.
function stopContainer(runtime, cidfile) {
  let id;
  try {
    id = readFileSync(cidfile, 'utf8').trim();
  } catch (error) {
    if (error.code !== 'ENOENT') console.error(error.message);
    return;
  }
  if (!/^[\da-f]{64}$/.test(id)) return;
  const result = spawnSync(runtime, ['kill', id], { stdio: 'inherit', timeout: 10_000 });
  if (result.error) console.error(`Failed to stop ${id}. ${result.error.message}`);
}

async function runTool(runtime, args, { stdin = 'ignore', cidfile } = {}) {
  const child = spawn(runtime, args, { stdio: [stdin, 'inherit', 'inherit'] });
  const release = onHarnessExit(() => {
    if (cidfile) stopContainer(runtime, cidfile);
    child.kill();
  });
  try {
    const [code] = await once(child, 'close');
    return code ?? 1;
  } finally {
    release();
  }
}

export function probeRuntimes(engine) {
  const runtimes = ['podman', 'docker'];
  if (!engine) return runtimes;
  if (!runtimes.includes(engine)) throw new Error('Expected CONTAINER_ENGINE to be podman or docker');
  return [engine];
}

// The whole run shares this memory limit, including the browser and any in-flight Godot processes.
export function probeRunArguments(image, cidfile) {
  return [
    'run',
    '--rm',
    '-i',
    '--cidfile',
    cidfile,
    '--env',
    'MATERIAL_SWEEP',
    '--env',
    'TEXTSCENE_PROBE_WORKERS=1',
    '--memory=8g',
    '--shm-size=1g',
    image,
    'bash',
    '-ec',
    CHECK,
  ];
}

async function main() {
  const runtime = probeRuntimes(process.env.CONTAINER_ENGINE).find(
    (name) => spawnSync(name, ['--version']).status === 0
  );
  if (!runtime) throw new Error('Install Podman or Docker to run the shader probes in the CI image');
  const read = (path) => readFileSync(join(REPO_ROOT, path), 'utf8');
  const image = probeImage(
    read('.github/ci-image/Dockerfile'),
    read('pnpm-lock.yaml'),
    JSON.parse(read('package.json'))
  );
  const dir = mkdtempSync(join(tmpdir(), 'shader-ci-'));
  const clean = () => rmSync(dir, { recursive: true, force: true });
  const release = onHarnessExit(clean);
  try {
    const id = join(dir, 'image');
    writeFileSync(join(dir, 'Dockerfile'), image);
    const status = await runTool(runtime, ['build', '--iidfile', id, dir]);
    if (status !== 0) {
      throw new Error(
        `${runtime} build exited with ${status}. Check that CI has published the image for the current Dockerfile and locked Playwright version.`
      );
    }
    const archive = join(dir, 'sources.tar');
    archiveSources(REPO_ROOT, archive);
    const source = openSync(archive, 'r');
    const cidfile = join(dir, 'container');
    try {
      const args = probeRunArguments(readFileSync(id, 'utf8').trim(), cidfile);
      process.exitCode = await runTool(runtime, args, { stdin: source, cidfile });
    } finally {
      closeSync(source);
    }
  } finally {
    release();
    clean();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
