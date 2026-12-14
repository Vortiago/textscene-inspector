import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { fixtureCheckout } from './fixtureCheckout.testkit.mjs';
import { goldenHeaderErrors } from './goldenHeaders.mjs';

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
