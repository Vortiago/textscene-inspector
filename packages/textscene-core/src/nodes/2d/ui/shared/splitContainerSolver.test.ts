/**
 * SplitContainer's native rect solve against literal inputs, never re-derived as the code does.
 * Numbers come from the `comparison.md` table of `unit-split-container.tscn` and
 * `unit-split-container-vertical.tscn` (Godot 4.6.3, `pnpm ref:godot --mode 2d`), or from a synthetic
 * `custom_minimum_size` case (never a Label) for the CLAMP path the fixtures' zero minimums miss.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defaultThemeAt } from '../../../../godot/scene/defaultTheme/defaultTheme';
import { defaultConstantsOf } from '../../../../r3f/controls/native/defaultThemeRecords';
import type { TscnNode } from '../../../../parser/types';
import { TscnParser } from '../../../../parser/TscnParser';
import { fixturesDir } from '../../../../parser/testing/parserKit';
import { joinPath } from '../../../../utils/nodePath';
import type { Vector2 } from '../../../../godot/math/vector';
import type { Rect2 } from '../../../../godot/math/rect2';
import { outOfTree } from '../../../../r3f/controls/native/outOfTree';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import { createSolveContext, solveControlTree } from '../../../../r3f/controls/native/controlRectSolver';
import {
  computeSplitDraggerPositions,
  isSplitGrabberVisible,
  makeSplitContainerLayout,
  splitContainerBoundaryChannel,
  makeSplitContainerMinimumSize,
  resolveSplitSeparation,
  splitContainerTextureSlots,
  splitGrabberIconRect,
  splitGrabberIconSize,
  splitGrabberThemeKey,
  type SplitAxisChild,
  type SplitChildInput,
} from './splitContainerSolver';
import type { SplitContainerProperties } from './splitContainer';
import {
  controlNode,
  solveNode as emptySolveNode,
  withThemeItems,
} from '../../../../r3f/controls/native/testing/solveNode';
import { SizeFlags } from '../../../../godot/scene/control';
import { controlProps } from '../control/testing/controlProps';
import { normalizeContainerLayoutResult } from '../../../../r3f/controls/native/controlRectSolver';

/**
 * The two-child case of `computeSplitDraggerPositions`: one boundary and the deprecated singular
 * `split_offset`. Returns `computed_split_offset`, where the separation band starts on the split axis.
 */
function computeSplitDraggerPosition(
  size: number,
  separation: number,
  first: SplitAxisChild,
  second: SplitAxisChild,
  splitOffset: number,
  collapsed: boolean,
  rtl = false
): number {
  return computeSplitDraggerPositions(size, separation, [first, second], [splitOffset], collapsed, rtl)[0]!;
}

const VIEWPORT: Rect2 = { x: 0, y: 0, w: 1152, h: 648 };
const FILL = 1;
const EXPAND_FILL = SizeFlags.FILL | SizeFlags.EXPAND;

function child(overrides: Partial<SplitChildInput> = {}): SplitChildInput {
  return {
    minSize: { x: 0, y: 0 },
    hSizeFlags: FILL,
    vSizeFlags: FILL,
    stretchRatio: 1,
    ...overrides,
  };
}

function axisChild(overrides: Partial<SplitAxisChild> = {}): SplitAxisChild {
  return { minSize: 0, expands: false, stretchRatio: 1, ...overrides };
}

// Every row below is `unit-split-container.tscn`'s comparison.md table, 400px wide, sep 12
// unless noted (measured with `pnpm ref:godot --mode 2d`).

describe('computeSplitDraggerPosition — unit-split-container.tscn rows, reproduced', () => {
  it('Both: both expand equally, split_offset 0 -> 194 | 12 | 194', () => {
    const pos = computeSplitDraggerPosition(
      400,
      12,
      axisChild({ expands: true }),
      axisChild({ expands: true }),
      0,
      false
    );
    expect(pos).toBe(194);
    expect(400 - pos - 12).toBe(194);
  });

  it('Offset: both expand, split_offset 60 -> 254 | 12 | 134', () => {
    const pos = computeSplitDraggerPosition(
      400,
      12,
      axisChild({ expands: true }),
      axisChild({ expands: true }),
      60,
      false
    );
    expect(pos).toBe(254);
    expect(400 - pos - 12).toBe(134);
  });

  it('Ratio: stretch_ratio 3:1 -> 294 | 12 | 94', () => {
    const first = axisChild({ expands: true, stretchRatio: 3 });
    const second = axisChild({ expands: true, stretchRatio: 1 });
    const pos = computeSplitDraggerPosition(400, 12, first, second, 0, false);
    expect(pos).toBe(294);
    expect(400 - pos - 12).toBe(94);
  });

  it('FirstOnly: only the first expands -> 388 | 12 | 0 (first eats everything but the reserved separation)', () => {
    const pos = computeSplitDraggerPosition(400, 12, axisChild({ expands: true }), axisChild(), 0, false);
    expect(pos).toBe(388);
    expect(400 - pos - 12).toBe(0);
  });

  it('Neither: neither expands, split_offset 120 -> 120 | 12 | 268 (rest position is 0, offset supplies the rest)', () => {
    const pos = computeSplitDraggerPosition(400, 12, axisChild(), axisChild(), 120, false);
    expect(pos).toBe(120);
    expect(400 - pos - 12).toBe(268);
  });

  it('second-only expands: rest position is also 0, same as neither', () => {
    const pos = computeSplitDraggerPosition(400, 12, axisChild(), axisChild({ expands: true }), 0, false);
    expect(pos).toBe(0);
  });

  it('SepZero: separation overridden to 0 but floored elsewhere; here at sep=8 (the floored value) -> 196 | 8 | 196', () => {
    const pos = computeSplitDraggerPosition(
      400,
      8,
      axisChild({ expands: true }),
      axisChild({ expands: true }),
      0,
      false
    );
    expect(pos).toBe(196);
    expect(400 - pos - 8).toBe(196);
  });

  it('Collapsed: split_offset 60 ignored while collapsed -> same as Both (194 | 12 | 194)', () => {
    const pos = computeSplitDraggerPosition(
      400,
      12,
      axisChild({ expands: true }),
      axisChild({ expands: true }),
      60,
      true
    );
    expect(pos).toBe(194);
  });

  it('DraggerCollapsed: HIDDEN_COLLAPSED forces sep=0 -> 200 | 0 | 200', () => {
    const pos = computeSplitDraggerPosition(
      400,
      0,
      axisChild({ expands: true }),
      axisChild({ expands: true }),
      0,
      false
    );
    expect(pos).toBe(200);
  });
});

describe('computeSplitDraggerPosition — unit-split-container-vertical.tscn rows, reproduced', () => {
  it('Both: both expand vertically -> 144 | 12 | 144 (height 300)', () => {
    const pos = computeSplitDraggerPosition(
      300,
      12,
      axisChild({ expands: true }),
      axisChild({ expands: true }),
      0,
      false
    );
    expect(pos).toBe(144);
  });

  it('Offset: split_offset 50 -> 194 | 12 | 94', () => {
    const pos = computeSplitDraggerPosition(
      300,
      12,
      axisChild({ expands: true }),
      axisChild({ expands: true }),
      50,
      false
    );
    expect(pos).toBe(194);
    expect(300 - pos - 12).toBe(94);
  });
});

// No fixture row has a nonzero minimum, so the clamp cases are synthetic custom_minimum_size cases.

describe('computeSplitDraggerPosition — CLAMP against synthetic custom_minimum_size', () => {
  it('split_offset pushed below the first child minimum clamps up to it', () => {
    // Neither expands: rest position 0; split_offset -50 would go negative,
    // clamped to first.minSize (30).
    const pos = computeSplitDraggerPosition(
      400,
      12,
      axisChild({ minSize: 30 }),
      axisChild({ minSize: 0 }),
      -50,
      false
    );
    expect(pos).toBe(30);
  });

  it('split_offset pushed past the valid range clamps to size - sep - second.minSize', () => {
    const pos = computeSplitDraggerPosition(
      400,
      12,
      axisChild({ minSize: 0 }),
      axisChild({ minSize: 40 }),
      500,
      false
    );
    expect(pos).toBe(400 - 12 - 40);
  });

  it('both expand equally but the computed midpoint undercuts the first minimum: clamps up', () => {
    // Unclamped midpoint would be 194 (as in "Both"); a 250px first-child
    // minimum forces the dragger to sit at 250 instead.
    const pos = computeSplitDraggerPosition(
      400,
      12,
      axisChild({ expands: true, minSize: 250 }),
      axisChild({ expands: true }),
      0,
      false
    );
    expect(pos).toBe(250);
  });

  it('collapsed still clamps even though split_offset is ignored', () => {
    const pos = computeSplitDraggerPosition(
      400,
      12,
      axisChild({ minSize: 300 }),
      axisChild(),
      9999, // ignored while collapsed
      true
    );
    expect(pos).toBe(300); // "neither expands" rest position (0) clamped up to first.minSize
  });
});

describe('makeSplitContainerLayout', () => {
  it('returns an empty array for zero children', () => {
    expect(layoutRects(false, { width: 400, height: 60 }, 12, [0], false, [])).toEqual([]);
  });

  it('a lone child fits the WHOLE container rect, both axes', () => {
    const rects = layoutRects(false, { width: 400, height: 60 }, 12, [0], false, [
      child({ minSize: { x: 10, y: 10 } }),
    ]);
    expect(rects).toEqual<Rect2[]>([{ x: 0, y: 0, w: 400, h: 60 }]);
  });

  it('HSplitContainer "Both" row: two FILL|EXPAND children, 400x60, sep 12', () => {
    const rects = layoutRects(false, { width: 400, height: 60 }, 12, [0], false, [
      child({ hSizeFlags: EXPAND_FILL }),
      child({ hSizeFlags: EXPAND_FILL }),
    ]);
    expect(rects).toEqual<Rect2[]>([
      { x: 0, y: 0, w: 194, h: 60 },
      { x: 206, y: 0, w: 194, h: 60 },
    ]);
  });

  it('VSplitContainer "Both" column: two FILL|EXPAND children on the vertical axis, 120x300, sep 12', () => {
    const rects = layoutRects(true, { width: 120, height: 300 }, 12, [0], false, [
      child({ vSizeFlags: EXPAND_FILL }),
      child({ vSizeFlags: EXPAND_FILL }),
    ]);
    expect(rects).toEqual<Rect2[]>([
      { x: 0, y: 0, w: 120, h: 144 },
      { x: 0, y: 156, w: 120, h: 144 },
    ]);
  });

  it('reading the wrong axis is a real bug the vertical fixture exists to catch: horizontal flags on a VSplitContainer take the "neither" branch', () => {
    const rects = layoutRects(true, { width: 120, height: 300 }, 12, [0], false, [
      child({ hSizeFlags: EXPAND_FILL }), // claims nothing: VSplit reads vSizeFlags
      child({ hSizeFlags: EXPAND_FILL }),
    ]);
    expect(rects[0]).toEqual<Rect2>({ x: 0, y: 0, w: 120, h: 0 });
  });
});

describe('makeSplitContainerMinimumSize', () => {
  it('sums both children plus ONE separation on the main axis; cross axis is the largest (horizontal)', () => {
    const sizes = [
      { x: 50, y: 20 },
      { x: 80, y: 30 },
    ];
    expect(minimumSizeOf(false, 12, sizes)).toEqual({ x: 50 + 80 + 12, y: 30 });
  });

  it('sums both children plus ONE separation on the main axis; cross axis is the largest (vertical)', () => {
    const sizes = [
      { x: 20, y: 50 },
      { x: 30, y: 80 },
    ];
    expect(minimumSizeOf(true, 12, sizes)).toEqual({ x: 30, y: 50 + 80 + 12 });
  });

  it('a single child needs no separation', () => {
    expect(minimumSizeOf(false, 99, [{ x: 40, y: 12 }])).toEqual({ x: 40, y: 12 });
  });

  it('no children => zero', () => {
    expect(minimumSizeOf(false, 10, [])).toEqual({ x: 0, y: 0 });
  });

  describe('out of the tree', () => {
    const box = (path: string, fields: object = {}): SolveNode => {
      const child = solveNode(`${path}/Tall`, 'Control', { customMinimumSize: { x: 20, y: 100 } });
      const n = solveNode(path, 'MarginContainer', {}, [child]);
      return { ...n, node: { ...n.node, ...fields } };
    };
    const minimumOutOfTree = (...children: SolveNode[]) => {
      const container = solveNode(
        'Split',
        'HSplitContainer',
        { themeOverrideConstants: { separation: 12 } },
        children
      );
      const ctx = {
        ...createSolveContext(nativeTheme(1)),
        combinedMinimumSize: (n: SolveNode) => (n.children.length > 0 ? { x: 20, y: 100 } : { x: 0, y: 0 }),
      };
      return makeSplitContainerMinimumSize(false)(outOfTree(container), ctx);
    };

    it('measures each child after the first before that child has children of its own', () => {
      expect(minimumOutOfTree(box('Split/A'), box('Split/B'))).toEqual({ x: 20 + 12, y: 100 });
      expect(minimumOutOfTree(solveNode('Split/A', 'Control', {}), box('Split/B'))).toEqual({ x: 12, y: 0 });
    });

    it('measures an instance with the children it has already', () => {
      const instance = box('Split/B', { uniqueNames: {} });
      expect(minimumOutOfTree(solveNode('Split/A', 'Control', {}), instance)).toEqual({ x: 12 + 20, y: 100 });
    });
  });
});

/** HSplitContainer's constants in the default theme table at scale 1 (`default_theme.cpp:1258-1266`). */
const TABLE_CONSTANTS = defaultConstantsOf(defaultThemeAt(1)).HSplitContainer!;

describe('resolveSplitSeparation', () => {
  const GRABBER_EXTENT = 8;

  function separationProps(overrides: Partial<SplitContainerProperties> = {}): SplitContainerProperties {
    return controlProps({ name: 'Split', ...overrides });
  }

  it('uses the default theme table separation (12) when nothing overrides it', () => {
    expect(resolveSplitSeparation(separationProps(), TABLE_CONSTANTS, GRABBER_EXTENT)).toBe(12);
  });

  it('floors an undersized theme_override_constants/separation (already folded into n.constants) at the grabber extent (8)', () => {
    expect(
      resolveSplitSeparation(separationProps(), { ...TABLE_CONSTANTS, separation: 0 }, GRABBER_EXTENT)
    ).toBe(8);
  });

  it('honours an oversized override', () => {
    expect(
      resolveSplitSeparation(separationProps(), { ...TABLE_CONSTANTS, separation: 30 }, GRABBER_EXTENT)
    ).toBe(30);
  });

  it('forces 0 for DRAGGER_HIDDEN_COLLAPSED regardless of theme/override', () => {
    expect(
      resolveSplitSeparation(
        separationProps({ draggerVisibility: 2 }),
        { ...TABLE_CONSTANTS, separation: 99 },
        GRABBER_EXTENT
      )
    ).toBe(0);
  });
});

function props(overrides: Partial<SplitContainerProperties> = {}): SplitContainerProperties {
  return controlProps({ name: 'Split', ...overrides });
}

describe('isSplitGrabberVisible', () => {
  it('hidden by DEFAULT: the default theme table autohide (1) with no mouse/drag state a static render ever has', () => {
    expect(isSplitGrabberVisible(props(), TABLE_CONSTANTS)).toBe(false);
  });

  it('visible when a scene overrides autohide to 0 (already folded into n.constants)', () => {
    expect(isSplitGrabberVisible(props(), { ...TABLE_CONSTANTS, autohide: 0 })).toBe(true);
  });

  it('still hidden with autohide overridden false if dragger_visibility is not VISIBLE', () => {
    expect(isSplitGrabberVisible(props({ draggerVisibility: 2 }), { ...TABLE_CONSTANTS, autohide: 0 })).toBe(
      false
    );
  });

  it('still hidden with autohide overridden false while collapsed', () => {
    expect(isSplitGrabberVisible(props({ collapsed: true }), { ...TABLE_CONSTANTS, autohide: 0 })).toBe(
      false
    );
  });
});

describe('splitGrabberIconRect', () => {
  it('centres an 8x48 icon in the horizontal separation band (HSplitContainer)', () => {
    const rect = splitGrabberIconRect(false, { width: 400, height: 60 }, 194, 12, { x: 8, y: 48 });
    // split_bar_rect = (194, 0, 12, 60); tex_pos = pos + (size - tex)*0.5
    expect(rect).toEqual<Rect2>({ x: 194 + (12 - 8) / 2, y: (60 - 48) / 2, w: 8, h: 48 });
  });

  it('centres a 48x8 icon in the vertical separation band (VSplitContainer)', () => {
    const rect = splitGrabberIconRect(true, { width: 120, height: 300 }, 144, 12, { x: 48, y: 8 });
    expect(rect).toEqual<Rect2>({ x: (120 - 48) / 2, y: 144 + (12 - 8) / 2, w: 48, h: 8 });
  });
});

function solveNode(
  path: string,
  type: string,
  properties: Record<string, unknown>,
  children: SolveNode[] = []
): SolveNode {
  const name = path.split('/').pop()!;
  const tscnNode: TscnNode = controlNode(name, type, { name, ...properties });
  // A local theme_override_constants/* reaches a solver through
  // `n.constants` (the walker folds it in unconditionally), not `node.properties`.
  const constants =
    (properties as { themeOverrideConstants?: SolveNode['constants'] }).themeOverrideConstants ?? {};
  return withThemeItems({ ...emptySolveNode(), path, node: tscnNode, children, constants });
}

/**
 * Runs `makeSplitContainerLayout` on a container of `inputs`, with `separation` as its
 * `theme_override_constants/separation`, and returns each child's rect in order.
 */
function layoutRects(
  vertical: boolean,
  size: { width: number; height: number },
  separation: number,
  splitOffsets: readonly number[],
  collapsed: boolean,
  inputs: readonly SplitChildInput[],
  rtl = false
): Rect2[] {
  const children = inputs.map((input, i) => ({
    node: solveNode(`Split/C${i}`, 'Control', {
      sizeFlagsHorizontal: input.hSizeFlags,
      sizeFlagsVertical: input.vSizeFlags,
      sizeFlagsStretchRatio: input.stretchRatio,
    }),
    minSize: input.minSize,
  }));
  const container = {
    ...solveNode(
      'Split',
      vertical ? 'VSplitContainer' : 'HSplitContainer',
      { splitOffsets, collapsed, themeOverrideConstants: { separation } },
      children.map(({ node }) => node)
    ),
    rtl,
  };
  const layout = makeSplitContainerLayout(vertical);
  const contentRect: Rect2 = { x: 0, y: 0, w: size.width, h: size.height };
  const result = layout(container, children, contentRect, createSolveContext(nativeTheme(1)));
  const rects = normalizeContainerLayoutResult(result).rects;
  return children.map(({ node }) => rects.get(node.path)!);
}

/**
 * Runs `makeSplitContainerMinimumSize` on a container whose children carry `childMinSizes` as
 * their `custom_minimum_size`, with `separation` as its `theme_override_constants/separation`.
 */
function minimumSizeOf(vertical: boolean, separation: number, childMinSizes: readonly Vector2[]): Vector2 {
  const children = childMinSizes.map((customMinimumSize, i) =>
    solveNode(`Split/C${i}`, 'Control', { customMinimumSize })
  );
  const container = solveNode(
    'Split',
    vertical ? 'VSplitContainer' : 'HSplitContainer',
    { themeOverrideConstants: { separation } },
    children
  );
  return makeSplitContainerMinimumSize(vertical)(container, createSolveContext(nativeTheme(1)));
}

describe('splitGrabberThemeKey (SplitContainer::_get_grabber_icon, split_container.cpp:281-292)', () => {
  it('is "grabber" for a fixed-axis type (HSplitContainer/VSplitContainer), regardless of the vertical argument', () => {
    expect(splitGrabberThemeKey('HSplitContainer', true)).toBe('grabber');
    expect(splitGrabberThemeKey('VSplitContainer', false)).toBe('grabber');
  });

  it('is "h_grabber"/"v_grabber" for the base SplitContainer, per its own vertical', () => {
    expect(splitGrabberThemeKey('SplitContainer', false)).toBe('h_grabber');
    expect(splitGrabberThemeKey('SplitContainer', true)).toBe('v_grabber');
  });
});

describe('splitGrabberIconSize', () => {
  it('is the vendored (transposed) default when nothing themed the grabber', () => {
    expect(splitGrabberIconSize('HSplitContainer', false, {}, 1)).toEqual({ x: 8, y: 48 });
    expect(splitGrabberIconSize('VSplitContainer', true, {}, 1)).toEqual({ x: 48, y: 8 });
  });

  it('is the vendored default at the theme scale, each axis alone: 4x24 at 0.5, 12x72 at 1.5', () => {
    expect(splitGrabberIconSize('HSplitContainer', false, {}, 0.5)).toEqual({ x: 4, y: 24 });
    expect(splitGrabberIconSize('HSplitContainer', false, {}, 1.5)).toEqual({ x: 12, y: 72 });
  });

  it('is the themed size when the walker resolved the type-appropriate slot', () => {
    expect(splitGrabberIconSize('HSplitContainer', false, { grabber: { x: 20, y: 60 } }, 1.5)).toEqual({
      x: 20,
      y: 60,
    });
    expect(splitGrabberIconSize('SplitContainer', true, { v_grabber: { x: 30, y: 10 } }, 1.5)).toEqual({
      x: 30,
      y: 10,
    });
  });
});

describe('splitContainerTextureSlots', () => {
  it('requests "grabber" for HSplitContainer/VSplitContainer when themed, ignoring any authored `vertical`', () => {
    const node: TscnNode = controlNode('S', 'HSplitContainer');
    const themed = {
      grabber: {
        ref: 'ExtResource("1")',
        resources: { externalResources: [], internalResources: [] },
        isHeldLocally: true,
      },
    };
    expect(splitContainerTextureSlots(node, themed)).toEqual([
      {
        key: 'grabber',
        ref: 'ExtResource("1")',
        scope: themed.grabber.resources,
        isHeldLocally: themed.grabber.isHeldLocally,
      },
    ]);
  });

  it('requests "v_grabber" for a base SplitContainer authored vertical=true', () => {
    const node: TscnNode = controlNode('S', 'SplitContainer', { vertical: true });
    const themed = {
      v_grabber: {
        ref: 'ExtResource("1")',
        resources: { externalResources: [], internalResources: [] },
        isHeldLocally: true,
      },
    };
    expect(splitContainerTextureSlots(node, themed)).toEqual([
      {
        key: 'v_grabber',
        ref: 'ExtResource("1")',
        scope: themed.v_grabber.resources,
        isHeldLocally: themed.v_grabber.isHeldLocally,
      },
    ]);
  });

  it('requests nothing when the type-appropriate slot has no themed answer', () => {
    const node: TscnNode = controlNode('S', 'HSplitContainer');
    expect(splitContainerTextureSlots(node, {})).toEqual([]);
  });
});

describe('makeSplitContainerLayout / makeSplitContainerMinimumSize — registered end-to-end', () => {
  afterEach(() => {
    controlSolverRegistry.clear();
  });

  it('reproduces the "Ratio" row (3:1 stretch) through the full solve', () => {
    controlSolverRegistry.registerContainerLayout('HSplitContainer', makeSplitContainerLayout(false));
    controlSolverRegistry.registerMinimumSize('HSplitContainer', makeSplitContainerMinimumSize(false));

    const root = solveNode(
      'Split',
      'HSplitContainer',
      {
        layoutMode: 1,
        offsetLeft: 0,
        offsetTop: 0,
        offsetRight: 400,
        offsetBottom: 60,
      },
      [
        solveNode('Split/RatioLeft', 'Control', {
          layoutMode: 2,
          sizeFlagsHorizontal: EXPAND_FILL,
          sizeFlagsStretchRatio: 3,
        }),
        solveNode('Split/RatioRight', 'Control', {
          layoutMode: 2,
          sizeFlagsHorizontal: EXPAND_FILL,
        }),
      ]
    );

    const ctx = createSolveContext(nativeTheme(1));
    const solved = solveControlTree([root], VIEWPORT, ctx);

    expect(solved.get('Split/RatioLeft')?.rect).toEqual({ x: 0, y: 0, w: 294, h: 60 });
    expect(solved.get('Split/RatioRight')?.rect).toEqual({ x: 306, y: 0, w: 94, h: 60 });
    // The container's SolvedControl carries the dragger position its ContainerLayoutFn computed,
    // so a painter reads it back rather than recomputing it from a narrower input: where
    // RatioLeft's rect ends, 294.
    expect(splitContainerBoundaryChannel.open(solved.get('Split')?.meta)).toEqual({
      draggerPositions: [294],
    });
  });

  it('widens on a themed "grabber" wider than the vendored default (_get_separation: MAX(theme separation, grabber width))', () => {
    controlSolverRegistry.registerContainerLayout('HSplitContainer', makeSplitContainerLayout(false));
    controlSolverRegistry.registerMinimumSize('HSplitContainer', makeSplitContainerMinimumSize(false));

    const root = {
      ...solveNode(
        'Split',
        'HSplitContainer',
        { layoutMode: 1, offsetLeft: 0, offsetTop: 0, offsetRight: 400, offsetBottom: 60 },
        [
          solveNode('Split/A', 'Control', { layoutMode: 2, customMinimumSize: { x: 50, y: 20 } }),
          solveNode('Split/B', 'Control', { layoutMode: 2, customMinimumSize: { x: 50, y: 20 } }),
        ]
      ),
      textureSlots: { grabber: { x: 40, y: 48 } },
    };

    const ctx = createSolveContext(nativeTheme(1));
    // The container's own combined minimum size: 50 + 50 + separation.
    // Vendored separation is MAX(theme.separation, 8) = 8; themed widens it to 40.
    expect(ctx.combinedMinimumSize(root)).toEqual({ x: 140, y: 20 });
  });

  it('the sealed boundary reports no dragger position with fewer than two sortable children', () => {
    controlSolverRegistry.registerContainerLayout('HSplitContainer', makeSplitContainerLayout(false));
    controlSolverRegistry.registerMinimumSize('HSplitContainer', makeSplitContainerMinimumSize(false));

    const root = solveNode(
      'Split',
      'HSplitContainer',
      { layoutMode: 1, offsetLeft: 0, offsetTop: 0, offsetRight: 400, offsetBottom: 60 },
      [solveNode('Split/Only', 'Control', { layoutMode: 2 })]
    );

    const ctx = createSolveContext(nativeTheme(1));
    const solved = solveControlTree([root], VIEWPORT, ctx);

    expect(splitContainerBoundaryChannel.open(solved.get('Split')?.meta)).toEqual({ draggerPositions: [] });
  });

  it('skips a hidden child and places every remaining one (split_container.cpp:966-968)', () => {
    controlSolverRegistry.registerContainerLayout('HSplitContainer', makeSplitContainerLayout(false));
    controlSolverRegistry.registerMinimumSize('HSplitContainer', makeSplitContainerMinimumSize(false));

    const root = solveNode(
      'Split',
      'HSplitContainer',
      {
        layoutMode: 1,
        offsetLeft: 0,
        offsetTop: 0,
        offsetRight: 400,
        offsetBottom: 60,
      },
      [
        solveNode('Split/Hidden', 'Control', { layoutMode: 2, visible: false }),
        solveNode('Split/A', 'Control', { layoutMode: 2 }),
        solveNode('Split/B', 'Control', { layoutMode: 2 }),
        solveNode('Split/C', 'Control', { layoutMode: 2 }),
      ]
    );

    const ctx = createSolveContext(nativeTheme(1));
    const solved = solveControlTree([root], VIEWPORT, ctx);

    // A, B and C are the sortable children (Hidden is skipped). Nothing expands, so `expands_seen`
    // stays 0, both defaults are 0 (`split_container.cpp:609-610`) and each clamps up to its low
    // bound: 0 and one separation. The last child takes the remainder.
    expect(solved.get('Split/A')?.rect).toEqual({ x: 0, y: 0, w: 0, h: 60 });
    expect(solved.get('Split/B')?.rect).toEqual({ x: 12, y: 0, w: 0, h: 60 });
    expect(solved.get('Split/C')?.rect).toEqual({ x: 24, y: 0, w: 376, h: 60 });
  });

  it('reads the actual committed unit-split-container.tscn fixture end-to-end ("Both" row)', () => {
    controlSolverRegistry.registerContainerLayout('HSplitContainer', makeSplitContainerLayout(false));
    controlSolverRegistry.registerMinimumSize('HSplitContainer', makeSplitContainerMinimumSize(false));

    const content = readFileSync(resolve(fixturesDir(), 'unit-split-container.tscn'), 'utf8');
    const scene = new TscnParser().parse(content);

    function toSolveTree(nodes: readonly TscnNode[], parentPath: string): SolveNode[] {
      return nodes.map((n) => {
        const path = joinPath(parentPath, n.name);
        // A local theme_override_constants/* reaches a solver through
        // `n.constants` (the walker folds it in unconditionally), not `node.properties`.
        const constants =
          (n.properties as { themeOverrideConstants?: SolveNode['constants'] }).themeOverrideConstants ?? {};
        return withThemeItems({
          ...emptySolveNode(),
          path,
          node: n,
          children: toSolveTree(n.children, path),
          constants,
        });
      });
    }

    const [rootNode] = scene.nodes;
    const tree = toSolveTree(rootNode ? [rootNode] : [], '');
    const ctx = createSolveContext(nativeTheme(1));
    const solved = solveControlTree(tree, VIEWPORT, ctx);

    expect(solved.get('Root/Both/BothLeft')?.rect).toEqual({ x: 0, y: 0, w: 194, h: 60 });
    expect(solved.get('Root/Both/BothRight')?.rect).toEqual({ x: 206, y: 0, w: 194, h: 60 });
    expect(solved.get('Root/FirstOnly/FirstOnlyLeft')?.rect).toEqual({ x: 0, y: 0, w: 388, h: 60 });
    expect(solved.get('Root/FirstOnly/FirstOnlyRight')?.rect).toEqual({ x: 400, y: 0, w: 0, h: 60 });
    expect(solved.get('Root/Neither/NeitherLeft')?.rect).toEqual({ x: 0, y: 0, w: 120, h: 60 });
    expect(solved.get('Root/Neither/NeitherRight')?.rect).toEqual({ x: 132, y: 0, w: 268, h: 60 });
    expect(solved.get('Root/SepZero/SepZeroLeft')?.rect).toEqual({ x: 0, y: 0, w: 196, h: 60 });
    expect(solved.get('Root/SepZero/SepZeroRight')?.rect).toEqual({ x: 204, y: 0, w: 196, h: 60 });
    expect(solved.get('Root/DraggerCollapsed/DraggerCollapsedLeft')?.rect).toEqual({
      x: 0,
      y: 0,
      w: 200,
      h: 60,
    });
    expect(solved.get('Root/DraggerCollapsed/DraggerCollapsedRight')?.rect).toEqual({
      x: 200,
      y: 0,
      w: 200,
      h: 60,
    });
  });

  it('reads the actual committed unit-split-container-vertical.tscn fixture end-to-end', () => {
    controlSolverRegistry.registerContainerLayout('VSplitContainer', makeSplitContainerLayout(true));
    controlSolverRegistry.registerMinimumSize('VSplitContainer', makeSplitContainerMinimumSize(true));

    const content = readFileSync(resolve(fixturesDir(), 'unit-split-container-vertical.tscn'), 'utf8');
    const scene = new TscnParser().parse(content);

    function toSolveTree(nodes: readonly TscnNode[], parentPath: string): SolveNode[] {
      return nodes.map((n) => {
        const path = joinPath(parentPath, n.name);
        // A local theme_override_constants/* reaches a solver through
        // `n.constants` (the walker folds it in unconditionally), not `node.properties`.
        const constants =
          (n.properties as { themeOverrideConstants?: SolveNode['constants'] }).themeOverrideConstants ?? {};
        return withThemeItems({
          ...emptySolveNode(),
          path,
          node: n,
          children: toSolveTree(n.children, path),
          constants,
        });
      });
    }

    const [rootNode] = scene.nodes;
    const tree = toSolveTree(rootNode ? [rootNode] : [], '');
    const ctx = createSolveContext(nativeTheme(1));
    const solved = solveControlTree(tree, VIEWPORT, ctx);

    expect(solved.get('Root/Both/BothTop')?.rect).toEqual({ x: 0, y: 0, w: 120, h: 144 });
    expect(solved.get('Root/Both/BothBottom')?.rect).toEqual({ x: 0, y: 156, w: 120, h: 144 });
    expect(solved.get('Root/Offset/OffsetTop')?.rect).toEqual({ x: 0, y: 0, w: 120, h: 194 });
    expect(solved.get('Root/Offset/OffsetBottom')?.rect).toEqual({ x: 0, y: 206, w: 120, h: 94 });
  });
});

// SplitContainer narrows to int before its arithmetic: `_get_valid_range` casts the size and both
// minimums, and `get_minimum_size` accumulates `minimum[axis] += (int)min_size[axis]`. Text
// minimums are fractional, so a surviving fraction moves a child rect by up to a pixel.
describe('computeSplitDraggerPosition — (int) narrowing of size and minimums', () => {
  it('truncates each child minimum on its own before clamping', () => {
    // lo = (int)10.9 = 10. Keeping the fraction would clamp up to 10.9.
    const pos = computeSplitDraggerPosition(
      400.7,
      12,
      axisChild({ minSize: 10.9 }),
      axisChild({ minSize: 20.9 }),
      -1000,
      false
    );
    expect(pos).toBe(10);
  });

  it('truncates the size and the second minimum for the upper bound', () => {
    // hi = (int)400.7 - 12 - (int)20.9 = 400 - 12 - 20 = 368.
    const pos = computeSplitDraggerPosition(
      400.7,
      12,
      axisChild({ minSize: 10.9 }),
      axisChild({ minSize: 20.9 }),
      1000,
      false
    );
    expect(pos).toBe(368);
  });

  it('truncates the size BEFORE the stretch ratio divides it, not after', () => {
    // `const int size = (int)get_size()[axis]` is read once at the top of
    // `_update_default_dragger_positions` (`split_container.cpp:527`), so the
    // rest position is `(int)(222 * 0.9) = 199`. Dividing the raw 222.9 first
    // gives 200.61 and lands a pixel further right.
    const pos = computeSplitDraggerPosition(
      222.9,
      0,
      axisChild({ expands: true, stretchRatio: 9 }),
      axisChild({ expands: true, stretchRatio: 1 }),
      0,
      false
    );
    expect(pos).toBe(199);
  });
});

describe('makeSplitContainerMinimumSize — (int) accumulation', () => {
  it('truncates each child minimum before summing the main axis', () => {
    // 10.9 -> 10, 20.9 -> 20, + separation 12 = 42. Summing raw gives 43.8.
    const min = minimumSizeOf(false, 12, [
      { x: 10.9, y: 5.9 },
      { x: 20.9, y: 7.9 },
    ]);
    expect(min.x).toBe(42);
  });

  it('truncates the cross-axis maximum too', () => {
    const min = minimumSizeOf(false, 12, [
      { x: 10.9, y: 5.9 },
      { x: 20.9, y: 7.9 },
    ]);
    expect(min.y).toBe(7);
  });
});

describe('computeSplitDraggerPosition under RTL', () => {
  it('inverts the clamped position against the axis size on a HORIZONTAL split (split_container.cpp:703-707)', () => {
    // `if (!vertical && is_layout_rtl()) dragger_positions[i] = size - dragger_positions[i] - sep`.
    // The "Offset" row above clamps to 254, so RTL reports 400 - 254 - 12 = 134.
    const pos = computeSplitDraggerPosition(
      400,
      12,
      axisChild({ expands: true }),
      axisChild({ expands: true }),
      60,
      false,
      true
    );
    expect(pos).toBe(134);
  });

  it('inverts a COLLAPSED position too (split_container.cpp:641-646)', () => {
    // The collapsed branch runs its own copy of the same inversion and drops
    // `split_offset`. Only the first child expands, so the LTR position is
    // `size - sep` = 388 and RTL is 400 - 388 - 12 = 0.
    const pos = computeSplitDraggerPosition(
      400,
      12,
      axisChild({ expands: true }),
      axisChild(),
      60,
      true,
      true
    );
    expect(pos).toBe(0);
  });

  it('is already axis-scoped: the `!vertical` guard belongs to the caller (split_container.cpp:703)', () => {
    // This function sees one axis, so a vertical caller passes `rtl && !vertical`.
    // `makeSplitContainerLayout` below enforces it.
    const pos = computeSplitDraggerPosition(
      300,
      12,
      axisChild({ expands: true }),
      axisChild({ expands: true }),
      50,
      false,
      false
    );
    expect(pos).toBe(194);
  });
});

describe('makeSplitContainerLayout under RTL', () => {
  it('gives the FIRST child the trailing band (split_container.cpp:738-751)', () => {
    // `start_pos = dragger_positions[0] + sep; end_pos = new_size[axis]` for
    // i == 0, then `start_pos = 0; end_pos = dragger_positions[0]` for i == 1,
    // with dragger_positions[0] = 400 - 254 - 12 = 134.
    const rects = layoutRects(
      false,
      { width: 400, height: 60 },
      12,
      [60],
      false,
      [child({ hSizeFlags: EXPAND_FILL }), child({ hSizeFlags: EXPAND_FILL })],
      true
    );
    expect(rects).toEqual<Rect2[]>([
      { x: 146, y: 0, w: 254, h: 60 },
      { x: 0, y: 0, w: 134, h: 60 },
    ]);
  });

  it('a lone child still fits the whole rect, but through fit_child_in_rect’s RTL arm (split_container.cpp:714-719, container.cpp:99,109)', () => {
    const rects = layoutRects(
      false,
      { width: 400, height: 60 },
      12,
      [0],
      false,
      [child({ minSize: { x: 40, y: 10 }, hSizeFlags: 0, vSizeFlags: 0 })],
      true
    );
    // No SIZE_FILL: width drops to 40 and, under RTL, sits at 400 - 40.
    expect(rects).toEqual<Rect2[]>([{ x: 360, y: 0, w: 40, h: 10 }]);
  });

  it('leaves a VERTICAL split unmoved (split_container.cpp:738-741)', () => {
    const rects = layoutRects(
      true,
      { width: 120, height: 300 },
      12,
      [0],
      false,
      [child({ vSizeFlags: EXPAND_FILL }), child({ vSizeFlags: EXPAND_FILL })],
      true
    );
    expect(rects).toEqual<Rect2[]>([
      { x: 0, y: 0, w: 120, h: 144 },
      { x: 0, y: 156, w: 120, h: 144 },
    ]);
  });
});

describe('makeSplitContainerLayout under RTL — registered end-to-end', () => {
  afterEach(() => {
    controlSolverRegistry.clear();
  });

  it('mirrors the "Ratio" row and reports the inverted dragger position (split_container.cpp:703-707,738-751)', () => {
    controlSolverRegistry.registerContainerLayout('HSplitContainer', makeSplitContainerLayout(false));
    controlSolverRegistry.registerMinimumSize('HSplitContainer', makeSplitContainerMinimumSize(false));

    const rtl = <T extends SolveNode>(n: T): T => ({ ...n, rtl: true });
    const root = rtl(
      solveNode(
        'Split',
        'HSplitContainer',
        { layoutMode: 1, offsetLeft: 0, offsetTop: 0, offsetRight: 400, offsetBottom: 60 },
        [
          rtl(
            solveNode('Split/RatioLeft', 'Control', {
              layoutMode: 2,
              sizeFlagsHorizontal: EXPAND_FILL,
              sizeFlagsStretchRatio: 3,
            })
          ),
          rtl(solveNode('Split/RatioRight', 'Control', { layoutMode: 2, sizeFlagsHorizontal: EXPAND_FILL })),
        ]
      )
    );

    const ctx = createSolveContext(nativeTheme(1));
    const solved = solveControlTree([root], VIEWPORT, ctx);

    // LTR puts RatioLeft at 0..294 and RatioRight at 306..400; RTL mirrors both.
    expect(solved.get('Split/RatioLeft')?.rect).toEqual({ x: 106, y: 0, w: 294, h: 60 });
    expect(solved.get('Split/RatioRight')?.rect).toEqual({ x: 0, y: 0, w: 94, h: 60 });
    // The grabber band sits at the inverted position, 400 - 294 - 12.
    expect(splitContainerBoundaryChannel.open(solved.get('Split')?.meta)).toEqual({ draggerPositions: [94] });
  });
});

/**
 * N children and `split_offsets` (`split_container.cpp:517-618,621-707,710-756`), hand-walked for
 * three `SIZE_EXPAND` children at ratio 1, minimum 20, in 300px at separation 12: each gets 276/3 =
 * 92 (`:583`), the defaults are 92 and 196 (`:605-617`), and `_get_valid_range` gives (20, 236)
 * and (52, 268) (`:318-337`).
 */
describe('split_offsets — three children (split_container.cpp:517-618,621-707)', () => {
  const EXPANDING = child({ minSize: { x: 20, y: 20 }, hSizeFlags: EXPAND_FILL });
  const THREE = [EXPANDING, EXPANDING, EXPANDING];

  function rects(offsets: readonly number[], children = THREE, collapsed = false, rtl = false) {
    return layoutRects(false, { width: 300, height: 40 }, 12, offsets, collapsed, children, rtl);
  }

  it('splits evenly at the default offsets', () => {
    expect(rects([0, 0])).toEqual([
      { x: 0, y: 0, w: 92, h: 40 },
      { x: 104, y: 0, w: 92, h: 40 },
      { x: 208, y: 0, w: 92, h: 40 },
    ]);
  });

  it('moves each dragger by its OWN entry (split_container.cpp:654-655)', () => {
    // CLAMP(92 - 30, 20, 236) = 62 and CLAMP(196 + 20, 52, 268) = 216.
    expect(rects([-30, 20])).toEqual([
      { x: 0, y: 0, w: 62, h: 40 },
      { x: 74, y: 0, w: 142, h: 40 },
      { x: 228, y: 0, w: 72, h: 40 },
    ]);
  });

  it('zero-fills an array shorter than the dragger count (split_container.cpp:632-634)', () => {
    // `resize_initialized` grows in place, so entry 0 survives and entry 1 is 0.
    expect(rects([-30])).toEqual([
      { x: 0, y: 0, w: 62, h: 40 },
      { x: 74, y: 0, w: 122, h: 40 },
      { x: 208, y: 0, w: 92, h: 40 },
    ]);
  });

  it('ignores entries past the dragger count', () => {
    expect(rects([-30, 20, 500, -500])).toEqual(rects([-30, 20]));
  });

  it('pushes an overlapping dragger right by the child between them (split_container.cpp:660-670)', () => {
    // CLAMP(92+100) = 192 and CLAMP(196-100) = 96; 96 < 192 + 12 + 20 = 224,
    // so the second dragger is pushed to 224 and the middle child is left at
    // exactly its own minimum.
    expect(rects([100, -100])).toEqual([
      { x: 0, y: 0, w: 192, h: 40 },
      { x: 204, y: 0, w: 20, h: 40 },
      { x: 236, y: 0, w: 64, h: 40 },
    ]);
  });

  it('ignores every offset while collapsed (split_container.cpp:636-647)', () => {
    expect(rects([-30, 20], THREE, true)).toEqual(rects([0, 0]));
  });

  it('places a NON-expanding trio at its minimums, every dragger clamped up (split_container.cpp:609-610)', () => {
    // No expand flag anywhere: `expands_seen` stays 0, so both defaults are 0
    // and each is clamped up to the accumulated minimum + separation.
    const fixed = (m: number) => child({ minSize: { x: m, y: m } });
    expect(rects([0, 0], [fixed(40), fixed(50), fixed(60)])).toEqual([
      { x: 0, y: 0, w: 40, h: 40 },
      { x: 52, y: 0, w: 50, h: 40 },
      { x: 114, y: 0, w: 186, h: 40 },
    ]);
  });

  it('mirrors every dragger under a horizontal RTL (split_container.cpp:701-707,741-748)', () => {
    // Each position inverts to `size - pos - sep`: 62 -> 226 and 216 -> 72,
    // and `_resort`'s RTL arm reads the children back from the opposite end.
    expect(rects([-30, 20], THREE, false, true)).toEqual([
      { x: 238, y: 0, w: 62, h: 40 },
      { x: 84, y: 0, w: 142, h: 40 },
      { x: 0, y: 0, w: 72, h: 40 },
    ]);
  });
});

describe('makeSplitContainerMinimumSize — one separation per dragger (split_container.cpp:827-829)', () => {
  it('adds sep * (children - 1), not a single separation', () => {
    expect(
      minimumSizeOf(false, 12, [
        { x: 20, y: 5 },
        { x: 30, y: 9 },
        { x: 40, y: 7 },
      ])
    ).toEqual({ x: 20 + 30 + 40 + 24, y: 9 });
  });
});
