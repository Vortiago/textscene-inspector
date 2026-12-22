import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fixtureCheckout } from './fixtureCheckout.testkit.mjs';
import { git, mergeBaseWithMain } from '../githooks/changes.mjs';
import {
  chapterEntryErrors,
  checkGoldenHeaders,
  checkLocalGoldenHeaders,
  goldenHeaderErrors,
  unknownTestCites,
} from './goldenHeaders.mjs';

const TRACKED = ['src/box.test.tsx', 'scripts/frame.engine.test.mjs', 'apps/web/view.spec.ts'];

function check(header, names = ['first', 'second'], file = 'unit-box-mesh.tscn') {
  const checkout = fixtureCheckout('', file);
  writeFileSync(checkout.file, header);
  return goldenHeaderErrors(
    names.map((name) => ({ name, file })),
    new Set(['first']),
    checkout.root
  );
}

function unknownCites(text) {
  const checkout = fixtureCheckout('', 'unit-box-mesh.tscn');
  writeFileSync(checkout.file, text);
  return unknownTestCites(TRACKED, checkout.root);
}

const LABELS = '; The one variable: a box mesh.\n; No other golden: none draws a box.\n';

it('accepts multi-state scenes with tracked tests before and after the scene tag', () => {
  expect(
    check(`${LABELS}; box.test.tsx\n[gd_scene format=3]\n\n; frame.engine.test.mjs and web/view.spec.ts.`)
  ).toEqual([]);
});

it('accepts a header that names its variables', () => {
  const header = '; The variables: a box and a sphere.\n; No other golden: none draws both.\n; box.test.tsx';
  expect(check(header)).toEqual([]);
});

it('requires a variable line in a new golden header', () => {
  expect(check('; No other golden: none draws a box.\n; box.test.tsx')).toEqual([
    'second: unit-box-mesh.tscn header needs a "; The one variable: …" or "; The variables: …" line',
  ]);
});

it('requires a line that says why no other golden shows the variable', () => {
  expect(check('; The one variable: a box mesh.\n; box.test.tsx')).toEqual([
    'second: unit-box-mesh.tscn header needs a "; No other golden: …" line on why no other golden shows it',
  ]);
});

it('requires a header reference even when a node mentions a tracked test', () => {
  expect(check(`${LABELS}[gd_scene format=3]\n[node name="Root"]\n; box.test.tsx`)).toEqual([
    'second: unit-box-mesh.tscn header must cite a tracked test file',
  ]);
});

it('leaves unchanged registrations and intentional errors alone', () => {
  expect(check('', ['first'])).toEqual([]);
  expect(check('', ['second'], 'edge-invalid-transform.tscn')).toEqual([]);
});

describe('unknownTestCites', () => {
  it('names each test that a fixture cites and no tracked file is', () => {
    expect(unknownCites('; box.test.tsx and wrong/box.test.tsx, missing.test.ts')).toEqual([
      'scenes/fixtures/unit-box-mesh.tscn cites unknown test wrong/box.test.tsx',
      'scenes/fixtures/unit-box-mesh.tscn cites unknown test missing.test.ts',
    ]);
  });

  it('reads the comments below the first section too', () => {
    expect(unknownCites('[gd_scene format=3]\n[node name="Root"]\n; missing.test.ts')).toHaveLength(1);
  });

  it('accepts a cite by name or by path, and text that is no comment (edge case)', () => {
    const text = '; box.test.tsx, web/view.spec.ts.\n[node name="missing.test.ts"]';
    expect(unknownCites(text)).toEqual([]);
  });
});

describe('chapterEntryErrors', () => {
  const chapter = (text) => new Map([['scripts/visual/scenes/geometry.mjs', text]]);

  it('accepts a new entry that opens with its one variable', () => {
    const text = "  // The one variable: a box.\n  { name: 'box', file: 'unit-box.tscn' },\n";
    expect(chapterEntryErrors(['box'], chapter(text))).toEqual([]);
  });

  it('accepts a new entry over several lines that opens with its variables', () => {
    const text =
      "  // The variables: a box,\n  // and a sphere.\n  {\n    name: 'box',\n    file: 'unit-box.tscn',\n  },\n";
    expect(chapterEntryErrors(['box'], chapter(text))).toEqual([]);
  });

  it('fails a new entry with no comment above it', () => {
    const text = "  { name: 'cone', file: 'unit-cone.tscn' },\n  { name: 'box', file: 'unit-box.tscn' },\n";
    expect(chapterEntryErrors(['box'], chapter(text))).toEqual([
      'box: its entry in scripts/visual/scenes/geometry.mjs must open with "// The one variable: …" or "// The variables: …"',
    ]);
  });

  it('fails a new entry whose comment names no variable', () => {
    const text = "  // A box.\n  { name: 'box', file: 'unit-box.tscn' },\n";
    expect(chapterEntryErrors(['box'], chapter(text))).toHaveLength(1);
  });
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
