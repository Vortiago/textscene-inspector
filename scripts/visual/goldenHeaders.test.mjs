import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fixtureCheckout } from './fixtureCheckout.testkit.mjs';
import { git, mergeBaseWithMain } from '../githooks/changes.mjs';
import {
  chapterEntryErrors,
  chapterPrefixErrors,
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

  it('accepts a new entry whose chapter note comes before its one variable', () => {
    const text =
      "  // Chapter: a mesh golden kept with its kin.\n  // The one variable: size.\n  { name: 'box', scene: 'a' },";
    expect(chapterEntryErrors(['box'], chapter(text))).toEqual([]);
  });

  it('accepts a new entry whose two-line chapter note comes before its one variable', () => {
    const text =
      "  // Chapter: a mesh golden,\n  // kept with its kin.\n  // The one variable: size.\n  { name: 'box', scene: 'a' },";
    expect(chapterEntryErrors(['box'], chapter(text))).toEqual([]);
  });

  it('fails a new entry whose comment holds a chapter note and no variables', () => {
    const text = "  // Chapter: a mesh golden kept with its kin.\n  { name: 'box', scene: 'a' },";
    expect(chapterEntryErrors(['box'], chapter(text))).toHaveLength(1);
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

describe('chapterPrefixErrors', () => {
  const entries = (...names) => names.map((name) => `  { name: '${name}', file: 'x.tscn' },`).join('\n');
  const GIZMOS = 'scripts/visual/scenes/gizmos.mjs';
  const GEOMETRY = 'scripts/visual/scenes/geometry.mjs';
  const chapters = (gizmos, geometry) =>
    new Map([
      [GIZMOS, entries(...gizmos)],
      [GEOMETRY, entries(...geometry)],
    ]);

  it('accepts a golden beside a golden that shares its first word', () => {
    expect(
      chapterPrefixErrors(
        chapters(['decal-selected', 'decal-gizmo'], ['decal-sizes', 'decal-new', 'box-mesh'])
      )
    ).toEqual([]);
  });

  it('rejects a golden whose first word only another chapter holds', () => {
    const scenes = chapters(['omni-light-3d', 'omni-light-3d-selected'], ['omni-light-shadow']);
    expect(chapterPrefixErrors(scenes)).toEqual([
      `omni-light-shadow: its entry in ${GEOMETRY} belongs in ${GIZMOS}, ` +
        'beside omni-light-3d, omni-light-3d-selected, or says why its chapter holds it on a "// Chapter: …" line',
    ]);
  });

  it('rejects a golden that was already there, not only a new one', () => {
    const scenes = chapters(['camera-selected', 'camera-gizmo'], ['camera-basic', 'box-mesh']);
    expect(chapterPrefixErrors(scenes)).toHaveLength(1);
  });

  it('accepts a golden whose entry says why its chapter holds it', () => {
    const geometry =
      "  // Chapter: a light's shadow, not its gizmo.\n  { name: 'omni-light-shadow', file: 'x.tscn' },";
    const scenes = new Map([
      [GIZMOS, entries('omni-light-3d', 'omni-light-3d-selected')],
      [GEOMETRY, geometry],
    ]);
    expect(chapterPrefixErrors(scenes)).toEqual([]);
  });

  it('accepts a golden whose first word no other golden has', () => {
    expect(chapterPrefixErrors(chapters(['omni-light-3d'], ['torus-mesh', 'box-mesh']))).toEqual([]);
  });
});

it('reports a misfiled golden beside the errors of a new golden, in one error', () => {
  vi.mocked(git)
    .mockImplementationOnce(() => '')
    .mockImplementationOnce(() => '');
  const chapters = new Map([
    ['scripts/visual/scenes/gizmos.mjs', "  { name: 'omni-light-3d', file: 'x.tscn' },"],
    [
      'scripts/visual/scenes/geometry.mjs',
      "  { name: 'omni-light-shadow', file: 'x.tscn' },\n  { name: 'box-new', file: 'x.tscn' },",
    ],
  ]);
  const check = () => checkGoldenHeaders([{ name: 'box-new', file: 'unit-box-mesh.tscn' }], 'HEAD', chapters);
  expect(check).toThrow(/omni-light-shadow: its entry[\s\S]*box-new: its entry/);
});
