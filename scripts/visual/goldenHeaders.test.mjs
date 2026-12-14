import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { fixtureCheckout } from './fixtureCheckout.testkit.mjs';
import { git, mergeBaseWithMain } from '../githooks/changes.mjs';
import { checkGoldenHeaders, checkLocalGoldenHeaders, goldenHeaderErrors } from './goldenHeaders.mjs';

function check(header, names = ['first', 'second'], file = 'unit-box-mesh.tscn') {
  const checkout = fixtureCheckout('', file);
  writeFileSync(checkout.file, header);
  return goldenHeaderErrors(
    names.map((name) => ({ name, file })),
    new Set(['first']),
    ['src/box.test.tsx', 'scripts/frame.engine.test.mjs', 'apps/web/view.spec.ts'],
    checkout.root
  );
}

it('accepts multi-state scenes with tracked tests before and after the scene tag', () => {
  expect(
    check('; box.test.tsx\n[gd_scene format=3]\n\n; frame.engine.test.mjs and web/view.spec.ts.')
  ).toEqual([]);
});

it('checks every reference on a new registration of an existing scene', () => {
  expect(check('; box.test.tsx and wrong/box.test.tsx, missing.test.ts')).toEqual([
    'second: unit-box-mesh.tscn header cites unknown test wrong/box.test.tsx',
    'second: unit-box-mesh.tscn header cites unknown test missing.test.ts',
  ]);
});

it('requires a header reference even when a node mentions a tracked test', () => {
  expect(check('[gd_scene format=3]\n[node name="Root"]\n; box.test.tsx')).toEqual([
    'second: unit-box-mesh.tscn header must cite a tracked test file',
  ]);
});

it('leaves unchanged registrations and intentional errors alone', () => {
  expect(check('', ['first'])).toEqual([]);
  expect(check('', ['second'], 'edge-invalid-transform.tscn')).toEqual([]);
});

vi.mock('../githooks/changes.mjs', () => ({
  git: vi.fn(() => {
    throw new Error('Git unavailable');
  }),
  mergeBaseWithMain: vi.fn(),
}));

it('captures in CI and from an artifact without invoking Git', () => {
  vi.clearAllMocks();
  const { root } = fixtureCheckout('');
  checkLocalGoldenHeaders([], root, 'false');
  writeFileSync(join(root, '.git'), '');
  checkLocalGoldenHeaders([], root, 'true');
  expect(mergeBaseWithMain).not.toHaveBeenCalled();
  expect(git).not.toHaveBeenCalled();
  expect(() => checkLocalGoldenHeaders([], root, 'false')).toThrow('Git unavailable');
});

it('checks the first parent explicitly in static CI, propagating Git failures', () => {
  expect(() => checkGoldenHeaders([], 'HEAD^1')).toThrow('Git unavailable');
  expect(git).toHaveBeenLastCalledWith(
    'ls-tree',
    '-r',
    '--name-only',
    'HEAD^1',
    '--',
    'scripts/visual/baselines'
  );
  expect(() => checkGoldenHeaders([], '--help')).toThrow('Expected a base revision');
});
