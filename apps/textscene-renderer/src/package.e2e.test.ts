/**
 * Builds @textscene/renderer once, then checks its bundle and its packed tarball. The bundle must
 * leave React, three.js and their ecosystem to the consumer, so a consumer has one copy of each,
 * and it must need no resolver condition and no CSS-module support. The Vite consumer in
 * `scripts/renderer-consumer` renders the same tarball in a browser.
 */

import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { declaredExports } from '@textscene/dev-kit';
import { findForbiddenHostInputs } from '../../../scripts/check-bundle-size/hostBundles.mjs';
import { packTarball, run } from '../../../scripts/packTarball.mjs';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(packageDir, '../..');
const distDir = join(packageDir, 'dist');
const bundlePath = join(distDir, 'index.js');
const bundleKey = 'dist/index.js';

/** One view draws every mode, its props are the options of `mountScene`, and core's internals stay out. */
const PUBLIC_VALUE_EXPORTS = [
  'TscnCanvas',
  'configureJobWorkers',
  'mountScene',
  'openScene',
  'serveRenderWorker',
  'variant',
];
const PUBLIC_TYPE_EXPORTS = [
  'BootSplash',
  'CameraState',
  'CanvasView',
  'EditorCameraNode',
  'GlbPart',
  'JobWidth',
  'NodeHandle',
  'RenderWorkerHandle',
  'RenderWorkerOptions',
  'ResourceProvider',
  'Scene',
  'SceneFailure',
  'SceneFile',
  'SceneFileFailure',
  'SceneFileState',
  'SceneValue',
  'UndrawnNode',
  'Variant',
  'View',
  'ViewFreelook',
  'ViewLoading',
  'ViewOptions',
  'ViewUpdate',
  'ViewQuality',
  'ViewShow',
  'ViewStatus',
  'ViewportMode',
];

/** The consumer installs each, so it has one React and one three.js. `mountScene` imports react-dom. */
const PEER_PACKAGES = ['@react-three/fiber', 'react', 'react-dom', 'three'];

type Metafile = {
  inputs: Record<string, unknown>;
  outputs: Record<string, { exports: string[]; imports: { path: string; external?: boolean }[] }>;
};

let metafile: Metafile;
let tarballDir: string;
let tarballEntries: string[];
let packedManifest: { peerDependencies: Record<string, string>; dependencies: Record<string, string> };

/** The package name of a bare specifier: `three/examples/jsm/x.js` is `three`, `@a/b/c` is `@a/b`. */
function packageOf(specifier: string): string {
  const [first = '', second = ''] = specifier.split('/');
  return first.startsWith('@') ? `${first}/${second}` : first;
}

const bareImports = () =>
  metafile.outputs[bundleKey]!.imports.map(({ path }) => path).filter((path) => !path.startsWith('.'));

beforeAll(() => {
  run('pnpm', ['--filter', '@textscene/renderer', 'build'], repoRoot);
  metafile = JSON.parse(readFileSync(join(distDir, 'index.meta.json'), 'utf8'));
  tarballDir = mkdtempSync(join(tmpdir(), 'renderer-tarball-'));
  const tarballPath = packTarball(packageDir, tarballDir);
  tarballEntries = run('tar', ['-tzf', tarballPath], tarballDir).split('\n').filter(Boolean);
  packedManifest = JSON.parse(run('tar', ['-xzOf', tarballPath, 'package/package.json'], tarballDir));
}, 180_000);

afterAll(() => {
  if (tarballDir) rmSync(tarballDir, { recursive: true });
});

describe('@textscene/renderer bundle', () => {
  it('exports exactly the public values', () => {
    expect([...metafile.outputs[bundleKey]!.exports].sort()).toEqual(PUBLIC_VALUE_EXPORTS);
  });

  it('exports exactly the public types, beside the values', () => {
    expect(declaredExports(join(distDir, 'index.d.ts'))).toEqual(
      [...PUBLIC_VALUE_EXPORTS, ...PUBLIC_TYPE_EXPORTS].sort()
    );
  });

  it('holds no module of React, three.js or their ecosystem, which the consumer supplies', () => {
    expect(Object.keys(metafile.inputs).length).toBeGreaterThan(100);
    expect(findForbiddenHostInputs(metafile)).toEqual([]);
  });

  it.each(PEER_PACKAGES)('imports %s from the consumer', (peer) => {
    expect(bareImports().map(packageOf)).toContain(peer);
  });

  it('imports only its peers and its dependencies', () => {
    const declared = [
      ...Object.keys(packedManifest.peerDependencies),
      ...Object.keys(packedManifest.dependencies),
    ];
    const undeclared = [...new Set(bareImports().map(packageOf))].filter((name) => !declared.includes(name));
    expect(undeclared).toEqual([]);
  });

  it('declares the peers the consumer must install', () => {
    expect(Object.keys(packedManifest.peerDependencies).sort()).toEqual([...PEER_PACKAGES].sort());
  });

  it('imports no workspace package and no stylesheet, so it needs no resolver condition', () => {
    const imports = bareImports();
    expect(imports.filter((path) => path.startsWith('@textscene/'))).toEqual([]);
    expect(imports.filter((path) => /\.css$/.test(path))).toEqual([]);
  });

  it('carries the canvas styles in the bundle, with no stylesheet beside it', () => {
    expect(Object.keys(metafile.inputs).some((input) => input.endsWith('TscnCanvas.module.css'))).toBe(true);
    expect(readdirSync(distDir).filter((name) => name.endsWith('.css'))).toEqual([]);
    expect(readFileSync(bundlePath, 'utf8')).toContain('touch-action');
  });
});

describe('@textscene/renderer tarball', () => {
  it('ships the bundle, the declarations, the licence and the notices', () => {
    expect(tarballEntries).toEqual(
      expect.arrayContaining([
        'package/dist/index.js',
        'package/dist/index.d.ts',
        'package/LICENSE',
        'package/README.md',
        'package/THIRD-PARTY-NOTICES.md',
      ])
    );
  });

  it('ships no metafile', () => {
    expect(tarballEntries.filter((entry) => entry.endsWith('.meta.json'))).toEqual([]);
  });

  it('resolves the workspace and catalog specifiers of its dependencies and peers', () => {
    const specifiers = [
      ...Object.values(packedManifest.peerDependencies),
      ...Object.values(packedManifest.dependencies),
    ];
    expect(specifiers.filter((range) => /^(catalog|workspace):/.test(range))).toEqual([]);
  });

  it('ships the notices of the third-party code it holds, and of no other', () => {
    const notices = readFileSync(join(packageDir, 'THIRD-PARTY-NOTICES.md'), 'utf8');
    expect(notices).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
    expect(notices).toContain('packages/textscene-core/src/godot/math/color.ts');
    expect(notices).toContain('## FastNoiseLite');
    expect(notices).toContain('## Open Sans font');
    expect(notices).toContain('## Godot shader templates');
    expect(notices).toContain('NVIDIA FXAA 3.11 by TIMOTHY LOTTES');
    expect(notices).not.toContain('## Godot demo projects');
  });
});
