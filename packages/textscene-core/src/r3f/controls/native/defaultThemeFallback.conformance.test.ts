/**
 * Drift guard: a Control whose type the default theme table holds reads each item the table holds through
 * `requiredThemeItem`. The tree build fills `n.colors`, `n.constants` and `n.styleBoxes` from the table, so
 * a direct read with a fallback of its own is a second copy of a Godot value.
 */
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultThemeAt } from '../../../godot/scene/defaultTheme/defaultTheme';
import { isCommentLine, isProductionSource, reportOffenders, walkSources } from '../../testing/sourceScan';

const SRC_ROOT = join(import.meta.dirname, '../../..');

/** Every Control folder and the native renderer: each reads the default theme through the table (ADR-0073). */
const SCANNED_TREES = ['nodes/2d/ui', 'nodes/windows', 'r3f/controls/native'].map((tree) =>
  join(SRC_ROOT, tree)
);

const SOURCES = walkSources(SCANNED_TREES, isProductionSource);

type ItemKind = 'colors' | 'constants' | 'styleBoxes';

/** Every item name the table holds for any type, by the record a Control reads it from. */
const HELD_NAMES: Readonly<Record<ItemKind, ReadonlySet<string>>> = (() => {
  const types = Object.values(defaultThemeAt(1).types);
  const namesOf = (pick: (type: (typeof types)[number]) => object) =>
    new Set(types.flatMap((type) => Object.keys(pick(type))));
  return {
    colors: namesOf((type) => type.colors),
    constants: namesOf((type) => type.constants),
    styleBoxes: namesOf((type) => type.styles),
  };
})();

/**
 * `colors['name']` or `colors.name`, and the same for `constants` and `styleBoxes`: a direct read, which
 * a `??`, a `!` or an `=== undefined` can follow. `requiredThemeItem(n.colors, 'name')` is no match.
 */
const DIRECT_READ = /\b(colors|constants|styleBoxes)(?:\[\s*['"`](\w+)['"`]\s*\]|\.(\w+))/g;

/** Constants a file reads for a type that has none in the table, while another type holds the name. */
const CONSTANTS_LEFT_OUT: Readonly<Record<string, { type: string; names: readonly string[] }>> = {
  'nodes/2d/ui/scrollcontainer/nativeSolver.ts': {
    type: 'ScrollContainer',
    names: ['scrollbar_h_separation', 'scrollbar_v_separation'],
  },
};

function fallbackLines(source: string, leftOut: readonly string[] = []): number[] {
  return source.split('\n').flatMap((line, index) => {
    if (isCommentLine(line)) return [];
    const isHeldFallback = [...line.matchAll(DIRECT_READ)].some(([, kind, bracketName, dotName]) => {
      const name = (bracketName ?? dotName)!;
      const isLeftOut = kind === 'constants' && leftOut.includes(name);
      return HELD_NAMES[kind as ItemKind].has(name) && !isLeftOut;
    });
    return isHeldFallback ? [index + 1] : [];
  });
}

describe('default theme fallback conformance', () => {
  it('reads every item the table holds through requiredThemeItem, with no fallback of its own', () => {
    const offenders = SOURCES.flatMap((source) => {
      const leftOut = CONSTANTS_LEFT_OUT[relative(SRC_ROOT, source.file)]?.names;
      return reportOffenders([source], (text) => fallbackLines(text, leftOut));
    });
    expect(
      offenders,
      `these lines repeat a default theme value: read it with requiredThemeItem: ${offenders.join(', ')}`
    ).toEqual([]);
  });

  it.each(Object.values(CONSTANTS_LEFT_OUT))('finds no $names for $type in the table', ({ type, names }) => {
    const { constants } = defaultThemeAt(1).types[type]!;
    expect(names.filter((name) => name in constants)).toEqual([]);
  });

  it('allows a fallback only on the names the file leaves out', () => {
    const read = '  const gap = n.constants.h_separation ?? 0;';
    expect(fallbackLines(read, ['h_separation'])).toEqual([]);
    expect(fallbackLines(read, ['v_separation'])).toEqual([1]);
  });

  it('would catch a fallback on an item the table holds, and only on one: the check is not vacuous', () => {
    expect(fallbackLines("  const c = n.colors['font_color'] ?? WHITE;")).toEqual([1]);
    expect(fallbackLines('  const box = n.styleBoxes.normal ?? EMPTY;')).toEqual([1]);
    expect(fallbackLines("  const gap = n.constants['h_separation'] ?? 4;")).toEqual([1]);
    expect(fallbackLines('  if (!n.constants.modulate_arrow) return WHITE;')).toEqual([1]);
    expect(fallbackLines("  const gap = requiredThemeItem(n.constants, 'h_separation');")).toEqual([]);
    expect(fallbackLines("  const gap = n.constants['paragraph_spacing'] ?? 0;")).toEqual([]);
    expect(fallbackLines("  // n.colors['font_color'] ?? WHITE")).toEqual([]);
  });
});
