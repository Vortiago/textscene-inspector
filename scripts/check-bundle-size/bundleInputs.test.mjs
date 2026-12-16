import { describe, expect, it } from 'vitest';
import { bundledPackageDirs, isBundleInput } from './bundleInputs.mjs';

const packages = new Map([
  ['app', { dir: 'apps/app', dependencies: ['@x/view', 'react'] }],
  ['@x/view', { dir: 'packages/view', dependencies: ['@x/core'] }],
  ['@x/core', { dir: 'packages/core', dependencies: [] }],
  ['@x/linter', { dir: 'apps/linter', dependencies: ['@x/core'] }],
]);

describe('bundledPackageDirs', () => {
  it('holds the entry package and every workspace package it depends on, directly or not', () => {
    expect(bundledPackageDirs(packages, 'app').sort()).toEqual([
      'apps/app',
      'packages/core',
      'packages/view',
    ]);
  });

  it('leaves out a workspace package the entry does not depend on', () => {
    expect(bundledPackageDirs(packages, 'app')).not.toContain('apps/linter');
  });

  it('holds nothing for a name the workspace lacks', () => {
    expect(bundledPackageDirs(packages, 'gone')).toEqual([]);
  });
});

describe('isBundleInput', () => {
  it('holds a source of a package the webview bundles', () => {
    expect(isBundleInput('packages/textscene-core/src/godot/math/vector.ts')).toBe(true);
  });

  it('holds the build config of the webview package', () => {
    expect(isBundleInput('apps/textscene-vscode/esbuild.config.mjs')).toBe(true);
  });

  it('leaves out a document beside the sources', () => {
    expect(isBundleInput('packages/textscene-core/src/README.md')).toBe(false);
  });

  it('leaves out a script outside every bundled package', () => {
    expect(isBundleInput('scripts/check-bundle-size/pushSize.mjs')).toBe(false);
  });
});
