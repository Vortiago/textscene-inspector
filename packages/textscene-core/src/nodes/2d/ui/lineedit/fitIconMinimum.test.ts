import { describe, expect, it } from 'vitest';
import { ZERO_RECT } from '../../../../godot/math/rect2';
import type { Vector2 } from '../../../../godot/math/vector';
import { AutoTranslateMode } from '../../../../godot/scene/node';
import { LineEditExpandMode } from '../../../../godot/scene/gui';
import { measureText } from '../../../../r3f/controls/native/text/measurer';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { createSolveContext } from '../../../../r3f/controls/native/controlRectSolver';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { controlNode, solveNode, withThemeItems } from '../../../../r3f/controls/native/testing/solveNode';
import { themeResource } from '../../../../r3f/controls/native/testing/themeResource';
import './index.r3f';
import { fittedIconMinimumSize, hasFittedIcon, readsStretchedSize } from './fitIconMinimum';
import type { LineEditProperties } from './types';

const SQUARE = { x: 16, y: 16 };
const FLAT = { x: 30, y: 0 };
/** The offsets of a LineEdit of 240x40. */
const WIDE = { offsetLeft: 20, offsetTop: 20, offsetRight: 260, offsetBottom: 60 };
/** The offsets of a LineEdit smaller than its minimum size. */
const NARROW = { offsetLeft: 20, offsetTop: 20, offsetRight: 30, offsetBottom: 30 };
const STRETCHED = { offsetLeft: 10, offsetRight: -10, anchorRight: 1, anchorBottom: 0.1 };
const FONT_30 = { themeOverrideFontSizes: { font_size: 30 } };

function fitted(icon: Vector2, properties: Partial<LineEditProperties> = {}): SolveNode {
  const all = { iconExpandMode: LineEditExpandMode.EXPAND_MODE_FIT_TO_LINE_EDIT, ...properties };
  const node = controlNode('L', 'LineEdit', all);
  return withThemeItems({ ...solveNode(), path: 'L', node, textureSlots: { right_icon: icon } });
}

/** The combined minimum size, as `get_combined_minimum_size()` prints it in Godot. */
function minimumOf(n: SolveNode): Vector2 {
  return createSolveContext(nativeTheme(1), measureText).combinedMinimumSize(n);
}

/** The combined minimum size of a LineEdit that enters the tree with anchors that give it `extent`. */
function minimumEnteredWith(extent: Vector2, n: SolveNode): Vector2 {
  const entered = () => ({ extent: () => extent, rect: () => ZERO_RECT });
  return createSolveContext(nativeTheme(1), measureText, { entered }).combinedMinimumSize(n);
}

// Each expected size is `get_combined_minimum_size()` in Godot 4.6.3, once the scene has loaded.
describe('the minimum size of a LineEdit whose icon fits the LineEdit', () => {
  it.each<[string, Vector2, Partial<LineEditProperties>, Vector2]>([
    ['a square icon', SQUARE, WIDE, { x: 132.5, y: 72 }],
    ['a square icon at half scale', SQUARE, { ...WIDE, rightIconScale: 0.5 }, { x: 88.5, y: 31 }],
    ['a flat icon', FLAT, WIDE, { x: 512.5, y: 31 }],
    ['an icon with no width', { x: 0, y: 30 }, WIDE, { x: 68.5, y: 72 }],
    ['an icon of negative width', { x: -30, y: 20 }, WIDE, { x: 0, y: 72 }],
    ['an icon with no area', { x: 0, y: 0 }, WIDE, { x: 0, y: 72 }],
    ['a clear button beside it', SQUARE, { ...WIDE, clearButtonEnabled: true }, { x: 132.5, y: 72 }],
  ])('counts %s once for each notification of the load', (_name, icon, properties, expected) => {
    expect(minimumOf(fitted(icon, properties))).toEqual(expected);
  });

  it('starts at the minimum without the icon where the offsets give less', () => {
    const custom = { ...NARROW, customMinimumSize: { x: 150, y: 0 } };
    expect(minimumOf(fitted(FLAT, custom))).toEqual({ x: 422.5, y: 31 });
  });

  it('starts at no size without offsets, as in a container', () => {
    expect(minimumOf(fitted(SQUARE))).toEqual({ x: 115.5, y: 55 });
    expect(minimumOf(fitted(FLAT))).toEqual({ x: 204.5, y: 31 });
  });

  it('keeps the size its anchors give at each recompute, never the first', () => {
    const extent = { x: 980, y: 60 };
    expect(minimumEnteredWith(extent, fitted(FLAT, STRETCHED))).toEqual({ x: 1184.5, y: 31 });
    expect(minimumEnteredWith(extent, fitted(SQUARE, STRETCHED))).toEqual({ x: 144.5, y: 84 });
  });

  it('holds the bare minimum size out of the tree, where its icon has no size', () => {
    expect(minimumOf({ ...fitted(SQUARE), isOutOfTree: true })).toEqual({ x: 68.5, y: 31 });
  });

  it('leaves the icon out of a stretched LineEdit that no solve enters into a tree', () => {
    expect(minimumOf(fitted(SQUARE, STRETCHED))).toEqual({ x: 68.5, y: 31 });
  });
});

describe('the notifications that recompute it', () => {
  const THREE_TIMES = { x: 444.5, y: 31 };

  it('leave out the translation where the node never translates (node.cpp:180-184)', () => {
    const n = fitted(FLAT, WIDE);
    const rawProperties = { auto_translate_mode: String(AutoTranslateMode.DISABLED) };
    expect(minimumOf({ ...n, node: { ...n.node, rawProperties } })).toEqual(THREE_TIMES);
  });

  it('leave out the visibility where the node or an ancestor is hidden (canvas_item.cpp:358-360)', () => {
    expect(minimumOf(fitted(FLAT, { ...WIDE, visible: false }))).toEqual(THREE_TIMES);
    expect(minimumOf({ ...fitted(FLAT, WIDE), parentVisibleInTree: false })).toEqual(THREE_TIMES);
  });
});

describe('the theme of the first recompute, which runs before THEME_CHANGED', () => {
  const FIRST_IN_DEFAULT_FONT = { x: 668, y: 50 };

  it('is the theme of the project, not an override of the node', () => {
    expect(minimumOf(fitted(FLAT, { ...WIDE, ...FONT_30 }))).toEqual(FIRST_IN_DEFAULT_FONT);
    expect(minimumOf(fitted(SQUARE, { ...NARROW, ...FONT_30 }))).toEqual({ x: 178, y: 66 });
    expect(minimumOf(fitted(FLAT, FONT_30))).toEqual({ x: 360, y: 50 });
  });

  it('is the theme of the project, not a Theme above the node', () => {
    const themeChain = [themeResource({ defaultFontSize: 30 })];
    expect(minimumOf({ ...fitted(FLAT, WIDE), themeChain })).toEqual(FIRST_IN_DEFAULT_FONT);
  });
});

describe('fittedIconMinimumSize', () => {
  const ctx = createSolveContext(nativeTheme(1), measureText);

  /** The sizes that the recomputes of `n` read, each of which leaves a minimum 10 wider and 1 higher. */
  function sizesRead(n: SolveNode): Vector2[] {
    const sizes: Vector2[] = [];
    fittedIconMinimumSize(n, ctx, (_n, size) => {
      sizes.push(size);
      return { x: size.x + 10, y: size.y + 1 };
    });
    return sizes;
  }

  it('hands each recompute the size that the one before left', () => {
    expect(sizesRead(fitted(SQUARE))).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 1 },
      { x: 20, y: 2 },
      { x: 30, y: 3 },
    ]);
  });

  it('asks once, without the icon, for a stretched LineEdit whose size no pass has solved', () => {
    const asked: [SolveNode['textureSlots'], Vector2][] = [];
    const minimum = fittedIconMinimumSize(fitted(SQUARE, STRETCHED), ctx, ({ textureSlots }, size) => {
      asked.push([textureSlots, size]);
      return { x: 68, y: 31 };
    });
    expect(asked).toEqual([[{}, { x: 0, y: 0 }]]);
    expect(minimum).toEqual({ x: 68, y: 31 });
  });

  it('holds the size of the offsets on the axis where the minimum is less', () => {
    const sizes: Vector2[] = [];
    const minimum = fittedIconMinimumSize(fitted(SQUARE, WIDE), ctx, (_n, size) => {
      sizes.push(size);
      return { x: 100, y: 72 };
    });
    // control.cpp:1775-1797
    const [outOfTree, ...recomputes] = sizes;
    expect(outOfTree).toEqual({ x: 0, y: 0 });
    expect(recomputes).toEqual(Array(4).fill({ x: 240, y: 72 }));
    expect(minimum).toEqual({ x: 100, y: 72 });
  });
});

describe('hasFittedIcon', () => {
  const withoutIcon = (properties: Partial<LineEditProperties> = {}) => ({
    ...fitted(SQUARE, properties),
    textureSlots: {},
  });

  it('holds for a right_icon and for a clear button', () => {
    expect(hasFittedIcon(fitted(SQUARE))).toBe(true);
    expect(hasFittedIcon(withoutIcon({ clearButtonEnabled: true }))).toBe(true);
  });

  it('is false with neither icon, and in each other expand mode', () => {
    expect(hasFittedIcon(withoutIcon())).toBe(false);
    for (const iconExpandMode of [
      undefined,
      LineEditExpandMode.EXPAND_MODE_ORIGINAL_SIZE,
      LineEditExpandMode.EXPAND_MODE_FIT_TO_TEXT,
    ]) {
      expect(hasFittedIcon(fitted(SQUARE, { iconExpandMode, clearButtonEnabled: true }))).toBe(false);
    }
  });

  // line_edit.cpp:2463
  it('holds for a right_icon with no area, which is still a valid texture', () => {
    expect(hasFittedIcon(fitted({ x: 0, y: 0 }))).toBe(true);
  });
});

describe('readsStretchedSize', () => {
  it('holds where the anchors of either axis are apart', () => {
    expect(readsStretchedSize(fitted(SQUARE, STRETCHED))).toBe(true);
    expect(readsStretchedSize(fitted(SQUARE, { anchorRight: 1 }))).toBe(true);
    expect(readsStretchedSize(fitted(SQUARE, { anchorTop: 0.5, anchorBottom: 1 }))).toBe(true);
  });

  it('is false for a stretched LineEdit with no fitted icon', () => {
    expect(readsStretchedSize(fitted(SQUARE, { ...STRETCHED, iconExpandMode: 0 }))).toBe(false);
    expect(readsStretchedSize({ ...fitted(SQUARE, STRETCHED), textureSlots: {} })).toBe(false);
  });

  // control.cpp:1765-1771
  it('is false where both anchors of an axis are at one place, whatever the place', () => {
    const centred = { anchorLeft: 0.5, anchorRight: 0.5, anchorTop: 1, anchorBottom: 1 };
    expect(readsStretchedSize(fitted(SQUARE, WIDE))).toBe(false);
    expect(readsStretchedSize(fitted(SQUARE, { ...WIDE, ...centred }))).toBe(false);
  });
});
