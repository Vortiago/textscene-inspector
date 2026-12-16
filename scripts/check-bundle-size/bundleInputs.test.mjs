import { describe, expect, it } from 'vitest';
import { bundledPackageDirs } from './bundleInputs.mjs';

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
