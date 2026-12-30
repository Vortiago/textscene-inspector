/**
 * The Control rect solve against `SolveNode` literals, with no React, cache or
 * mock. Each expected number cites Godot source or is hand-worked from it, never
 * re-derived the way the code does.
 */
import { skippedPast } from './testing/composedPlacement';
import { afterEach, describe, expect, it } from 'vitest';
import type { TscnNode } from '../../../parser/types';
import type { ParsedHeading } from '../../../parser/utils';
import { parseControl } from '../../../nodes/2d/ui/control/parser';
import type { Rect2 } from '../../../godot/math/rect2';
import { TRANSFORM2D_IDENTITY } from '../../../godot/math/transform2d';
import type { SolveNode } from './solveTree';
import { nativeTheme } from './nativeTheme';
import { controlSolverRegistry, type ContainerLayoutFn, type SolveContext } from './solverRegistry';
import { combinedMinimumSize, createSolveContext, solveControlTree } from './controlRectSolver';
import { defineChannel } from './solveHandoff';
import { controlNode, solveNode } from './testing/solveNode';

const VIEWPORT: Rect2 = { x: 0, y: 0, w: 1152, h: 648 };

/** A `ControlProperties`-shaped bag, loosely typed so fixtures can build one field at a time without satisfying the whole interface. */
type Props = Record<string, unknown>;

function node(path: string, type: string, properties: Props, children: SolveNode[] = []): SolveNode {
  const name = path.split('/').pop()!;
  const tscnNode: TscnNode = controlNode(name, type, { name, ...properties });
  return { ...solveNode(), path, node: tscnNode, children };
}

function ctx(): SolveContext {
  return createSolveContext(nativeTheme(1));
}

/**
 * A `SolveNode` built as the render path builds one: raw `.tscn` keys through the
 * real `parseControl`, with `rawProperties` and `rawPropertiesOrderReliable` set as
 * `core/NodeRegistry.ts` sets them (ADR-0035), so the file order is a real parse's.
 */
function orderedNode(path: string, type: string, rawProperties: Record<string, string>): SolveNode {
  const name = path.split('/').pop()!;
  const heading: ParsedHeading = { type: 'node', attributes: { name, type } };
  const tscnNode: TscnNode = {
    name,
    type,
    children: [],
    properties: parseControl(heading, rawProperties),
    rawProperties,
    rawPropertiesOrderReliable: true,
  };
  return { ...solveNode(), path, node: tscnNode, children: [] };
}

describe('solveControlTree: LayoutPreset table (control.cpp::set_anchors_preset)', () => {
  // scene/gui/control.cpp :: Control::set_anchors_preset (:1114-1229). With no
  // offsets or minimum, the rect is the anchors times the 1152x648 viewport.
  // `layout_mode` is UNCONTROLLED (3), a parentless Control's stored mode, which
  // `_set_anchors_layout_preset` does not bail on (control.cpp:990-993).
  const presetRects: Record<number, Rect2> = {
    0: { x: 0, y: 0, w: 0, h: 0 }, // TOP_LEFT
    1: { x: 1152, y: 0, w: 0, h: 0 }, // TOP_RIGHT
    2: { x: 0, y: 648, w: 0, h: 0 }, // BOTTOM_LEFT
    3: { x: 1152, y: 648, w: 0, h: 0 }, // BOTTOM_RIGHT
    4: { x: 0, y: 324, w: 0, h: 0 }, // CENTER_LEFT
    5: { x: 576, y: 0, w: 0, h: 0 }, // CENTER_TOP
    6: { x: 1152, y: 324, w: 0, h: 0 }, // CENTER_RIGHT
    7: { x: 576, y: 648, w: 0, h: 0 }, // CENTER_BOTTOM
    8: { x: 576, y: 324, w: 0, h: 0 }, // CENTER
    9: { x: 0, y: 0, w: 0, h: 648 }, // LEFT_WIDE
    10: { x: 0, y: 0, w: 1152, h: 0 }, // TOP_WIDE
    11: { x: 1152, y: 0, w: 0, h: 648 }, // RIGHT_WIDE
    12: { x: 0, y: 648, w: 1152, h: 0 }, // BOTTOM_WIDE
    13: { x: 576, y: 0, w: 0, h: 648 }, // VCENTER_WIDE
    14: { x: 0, y: 324, w: 1152, h: 0 }, // HCENTER_WIDE
    15: { x: 0, y: 0, w: 1152, h: 648 }, // FULL_RECT
  };

  for (const [preset, expected] of Object.entries(presetRects)) {
    it(`preset ${preset} resolves to ${JSON.stringify(expected)}`, () => {
      const root = node('Root', 'Control', { layoutMode: 3, anchorsPreset: Number(preset) });
      const solved = solveControlTree([root], VIEWPORT, ctx());
      expect(solved.get('Root')?.rect).toEqual(expected);
    });
  }
});

describe('solveControlTree: explicit anchor_* + offset_* (incl. negative offsets)', () => {
  it('a centred anchor (0.5,0.5,0.5,0.5) with symmetric offsets sizes a centred dialog', () => {
    // edge_pos[i] = offset[i] + anchor[i] * area (control.cpp:1766-1767):
    // left = -50 + 0.5*1152 = 526, right = 50 + 0.5*1152 = 626 → w = 100
    // top = -20 + 0.5*648 = 304, bottom = 20 + 0.5*648 = 344 → h = 40
    const root = node('Root', 'Control', {
      anchorLeft: 0.5,
      anchorTop: 0.5,
      anchorRight: 0.5,
      anchorBottom: 0.5,
      offsetLeft: -50,
      offsetTop: -20,
      offsetRight: 50,
      offsetBottom: 20,
    });
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root')?.rect).toEqual({ x: 526, y: 304, w: 100, h: 40 });
  });

  it('anchors at 0 with a negative left/top offset places the rect partly off the parent', () => {
    // left = -10 + 0*1152 = -10, right = 90 + 0*1152 = 90 → w = 100
    // top = -5 + 0*648 = -5, bottom = 45 + 0*648 = 45 → h = 50
    const root = node('Root', 'Control', {
      anchorLeft: 0,
      anchorTop: 0,
      anchorRight: 0,
      anchorBottom: 0,
      offsetLeft: -10,
      offsetTop: -5,
      offsetRight: 90,
      offsetBottom: 45,
    });
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root')?.rect).toEqual({ x: -10, y: -5, w: 100, h: 50 });
  });
});

describe('solveControlTree: size floored at custom_minimum_size', () => {
  it('clamps size up to custom_minimum_size, position unchanged under the default GROW_DIRECTION_END', () => {
    // control.cpp:1773-1797. Raw rect x=571,y=319,w=10,h=10, minimum (80,24).
    // GROW_DIRECTION_END (control.h:209-210, the default) keeps the position.
    // Explicit anchors, not the CENTER preset, which implies BOTH.
    const root = node('Root', 'Control', {
      anchorLeft: 0.5,
      anchorTop: 0.5,
      anchorRight: 0.5,
      anchorBottom: 0.5,
      offsetLeft: -5,
      offsetTop: -5,
      offsetRight: 5,
      offsetBottom: 5,
      customMinimumSize: { x: 80, y: 24 },
    });
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root')?.rect).toEqual({ x: 571, y: 319, w: 80, h: 24 });
  });

  it('GROW_DIRECTION_BEGIN/BOTH shift the position by the shortfall (control.cpp:1776-1794)', () => {
    // Same raw 10x10 box at (571,319). growHorizontal=BEGIN(0): x += 10-80 = -70 → 501.
    // growVertical=BOTH(2): y += 0.5*(10-24) = -7 → 312.
    const root = node('Root', 'Control', {
      anchorLeft: 0.5,
      anchorTop: 0.5,
      anchorRight: 0.5,
      anchorBottom: 0.5,
      offsetLeft: -5,
      offsetTop: -5,
      offsetRight: 5,
      offsetBottom: 5,
      customMinimumSize: { x: 80, y: 24 },
      growHorizontal: 0,
      growVertical: 2,
    });
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root')?.rect).toEqual({ x: 501, y: 312, w: 80, h: 24 });
  });

  it('shifts by the shortfall of the stored sizes, so a half pixel stays one (control.cpp:1773-1782)', () => {
    const root = node('Root', 'Control', {
      anchorLeft: 1,
      anchorRight: 1,
      offsetLeft: -400.5,
      offsetRight: -390.4,
      customMinimumSize: { x: 10.1, y: 0 },
      growHorizontal: 0,
    });
    const solved = solveControlTree([root], { x: 0, y: 0, w: 1000, h: 600 }, ctx());
    expect(solved.get('Root')?.rect.x).toBe(599.5);
  });
});

describe('solveControlTree: grow direction derived from anchors_preset', () => {
  afterEach(() => {
    controlSolverRegistry.clear();
  });

  // `Control::_set_anchors_layout_preset` (control.cpp:982-1032) ends with
  // `set_grow_direction_preset` (:1373-1428), so a preset alone implies its grow.
  // Each expected rect is Godot 4.6.3's `Control::get_rect()` in a SubViewport of
  // this VIEWPORT size.

  // One 10x10 raw box per preset, floored against a 40x40 custom_minimum_size so
  // the grow branch fires on BOTH axes for every row. The two WIDE-preset offsets
  // differ because a wide anchor pair would otherwise span the viewport and never
  // reach its minimum on that axis.
  const growMatrix: Array<{
    preset: number;
    label: string;
    anchors: [number, number, number, number];
    offsets: [number, number, number, number];
    expected: Rect2;
  }> = [
    // TOP_LEFT: (END, END), the most common preset, guarding the table's first
    // entry: END leaves the position alone.
    {
      preset: 0,
      label: 'TOP_LEFT',
      anchors: [0, 0, 0, 0],
      offsets: [-5, -5, 5, 5],
      expected: { x: -5, y: -5, w: 40, h: 40 },
    },
    // TOP_RIGHT: (BEGIN, END): x shifts back by the full 30px shortfall.
    {
      preset: 1,
      label: 'TOP_RIGHT',
      anchors: [1, 0, 1, 0],
      offsets: [-5, -5, 5, 5],
      expected: { x: 1117, y: -5, w: 40, h: 40 },
    },
    // BOTTOM_RIGHT: (BEGIN, BEGIN): both axes shift back.
    {
      preset: 3,
      label: 'BOTTOM_RIGHT',
      anchors: [1, 1, 1, 1],
      offsets: [-5, -5, 5, 5],
      expected: { x: 1117, y: 613, w: 40, h: 40 },
    },
    // CENTER_TOP: (BOTH, END): x splits the shortfall (571 - 15), y holds.
    {
      preset: 5,
      label: 'CENTER_TOP',
      anchors: [0.5, 0, 0.5, 0],
      offsets: [-5, -5, 5, 5],
      expected: { x: 556, y: -5, w: 40, h: 40 },
    },
    // CENTER_BOTTOM: (BOTH, BEGIN).
    {
      preset: 7,
      label: 'CENTER_BOTTOM',
      anchors: [0.5, 1, 0.5, 1],
      offsets: [-5, -5, 5, 5],
      expected: { x: 556, y: 613, w: 40, h: 40 },
    },
    // LEFT_WIDE: (END, BOTH), the one row whose vertical anchors span the
    // viewport, so its offsets pull the raw box back to 10px tall (319..329).
    {
      preset: 9,
      label: 'LEFT_WIDE',
      anchors: [0, 0, 0, 1],
      offsets: [-5, 319, 5, -319],
      expected: { x: -5, y: 304, w: 40, h: 40 },
    },
  ];

  for (const { preset, label, anchors, offsets, expected } of growMatrix) {
    it(`preset ${preset} (${label}) floors to ${JSON.stringify(expected)} under layout_mode 1`, () => {
      const root = node('Root', 'Control', {
        layoutMode: 1,
        anchorsPreset: preset,
        anchorLeft: anchors[0],
        anchorTop: anchors[1],
        anchorRight: anchors[2],
        anchorBottom: anchors[3],
        offsetLeft: offsets[0],
        offsetTop: offsets[1],
        offsetRight: offsets[2],
        offsetBottom: offsets[3],
        customMinimumSize: { x: 40, y: 40 },
      });
      const solved = solveControlTree([root], VIEWPORT, ctx());
      expect(solved.get('Root')?.rect).toEqual(expected);
    });
  }

  it('a CENTER-preset node taller than its anchored box centres on the half-pixel', () => {
    // A themed Button whose margins push its minimum height past its anchored
    // height. Raw box x = 516, w = 120, y = 308, h = 32. CENTER (8) implies
    // v_grow = BOTH, so y += 0.5*(32 - 35) → 306.5, a half-pixel top Godot's
    // get_rect() also gives.
    const root = node('Root', 'Control', {
      layoutMode: 1,
      anchorsPreset: 8,
      offsetLeft: -60,
      offsetTop: -16,
      offsetRight: 60,
      offsetBottom: 16,
      customMinimumSize: { x: 0, y: 35 },
    });
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root')?.rect).toEqual({ x: 516, y: 306.5, w: 120, h: 35 });
  });

  it('the same CENTER-preset node is untouched when its minimum fits inside the anchored box', () => {
    // Grow direction is inert unless the floor fires: the raw anchored rect
    // stands whatever the preset implies.
    const root = node('Root', 'Control', {
      layoutMode: 1,
      anchorsPreset: 8,
      offsetLeft: -60,
      offsetTop: -16,
      offsetRight: 60,
      offsetBottom: 16,
      customMinimumSize: { x: 0, y: 0 },
    });
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root')?.rect).toEqual({ x: 516, y: 308, w: 120, h: 32 });
  });

  it('the same CENTER-preset node is wholly non-operational when layout_mode is absent', () => {
    // `_set_anchors_layout_preset` bails outside ANCHORS or UNCONTROLLED
    // (control.cpp:990-993), and the mode defaults to POSITION (control.h:201). So
    // with no `layout_mode` the raw box is the offsets (-60,-16,120,32), and grow
    // stays END: the 35 minimum grows downward.
    const root = node('Root', 'Control', {
      anchorsPreset: 8,
      offsetLeft: -60,
      offsetTop: -16,
      offsetRight: 60,
      offsetBottom: 16,
      customMinimumSize: { x: 0, y: 35 },
    });
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root')?.rect).toEqual({ x: -60, y: -16, w: 120, h: 35 });
  });

  it('an authored grow_vertical still wins over the preset it contradicts', () => {
    // Same node as the half-pixel case, with grow_vertical = END (1) authored:
    // the position holds at 308 despite CENTER implying BOTH.
    const root = node('Root', 'Control', {
      layoutMode: 1,
      anchorsPreset: 8,
      offsetLeft: -60,
      offsetTop: -16,
      offsetRight: 60,
      offsetBottom: 16,
      customMinimumSize: { x: 0, y: 35 },
      growVertical: 1,
    });
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root')?.rect).toEqual({ x: 516, y: 308, w: 120, h: 35 });
  });

  it("a container child's own preset-derived grow re-floors the cell it was handed", () => {
    // `Container::fit_child_in_rect` ends in `Control::set_rect` → `_size_changed`,
    // so a child handed a cell smaller than its own minimum still grows per its
    // OWN grow direction. Cell (0,0,10,10) against a 40x40 minimum, CENTER_TOP (5)
    // → (BOTH, END): x += 0.5*(10-40) = -15, y holds.
    const layout: ContainerLayoutFn = (n) =>
      new Map(n.children.map((child) => [child.path, { x: 0, y: 0, w: 10, h: 10 }]));
    controlSolverRegistry.registerContainerLayout('GrowCellContainer', layout);

    const child = node('Box/Child', 'Control', {
      layoutMode: 1,
      anchorsPreset: 5,
      customMinimumSize: { x: 40, y: 40 },
    });
    const root = node('Box', 'GrowCellContainer', { anchorsPreset: 15 }, [child]);
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Box/Child')?.rect).toEqual({ x: -15, y: 0, w: 40, h: 40 });
  });
});

describe('solveControlTree: nested free Controls resolve against their parent rect', () => {
  it("a FULL_RECT child under a free Control fills the PARENT's rect, not the viewport", () => {
    const child = node('Root/Child', 'Control', { layoutMode: 1, anchorsPreset: 15 });
    const root = node(
      'Root',
      'Control',
      {
        anchorLeft: 0,
        anchorTop: 0,
        anchorRight: 0,
        anchorBottom: 0,
        offsetLeft: 100,
        offsetTop: 50,
        offsetRight: 500,
        offsetBottom: 350,
      },
      [child]
    );
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root')?.rect).toEqual({ x: 100, y: 50, w: 400, h: 300 });
    // Relative to the parent's own top-left (400x300), NOT the 1152x648 viewport.
    expect(solved.get('Root/Child')?.rect).toEqual({ x: 0, y: 0, w: 400, h: 300 });
  });

  it('a doubly-nested free Control resolves against its immediate parent two levels deep', () => {
    const grandchild = node('Root/Child/Grandchild', 'Control', {
      anchorLeft: 0.5,
      anchorTop: 0.5,
      anchorRight: 0.5,
      anchorBottom: 0.5,
      offsetLeft: -10,
      offsetTop: -10,
      offsetRight: 10,
      offsetBottom: 10,
    });
    const child = node('Root/Child', 'Control', { layoutMode: 1, anchorsPreset: 15 }, [grandchild]);
    const root = node(
      'Root',
      'Control',
      {
        anchorLeft: 0,
        anchorTop: 0,
        anchorRight: 0,
        anchorBottom: 0,
        offsetLeft: 0,
        offsetTop: 0,
        offsetRight: 200,
        offsetBottom: 100,
      },
      [child]
    );
    const solved = solveControlTree([root], VIEWPORT, ctx());
    // Child fills the 200x100 parent; grandchild centres in THAT (100,50) ± 10.
    expect(solved.get('Root/Child')?.rect).toEqual({ x: 0, y: 0, w: 200, h: 100 });
    expect(solved.get('Root/Child/Grandchild')?.rect).toEqual({ x: 90, y: 40, w: 20, h: 20 });
  });
});

describe('solveControlTree: a promoted Control anchors against its DIRECT parent CanvasItem', () => {
  afterEach(() => {
    controlSolverRegistry.clear();
  });

  // `Control::get_parent_anchorable_rect` (control.cpp:685-711) casts only the
  // direct parent (canvas_item.cpp:565-571). Only `Control` overrides
  // `get_anchorable_rect` (control.cpp:1563-1566), and `CanvasItem`'s is a zero
  // rect (canvas_item.h:414), so a Control under a Node2D anchors against nothing.
  const NODE2D_PARENT = TRANSFORM2D_IDENTITY;

  function promoted(path: string, properties: Props, children: SolveNode[] = []): SolveNode {
    return { ...node(path, 'Control', properties, children), skippedItems: skippedPast(NODE2D_PARENT) };
  }

  it('anchors against a ZERO rect rather than the Control it was promoted to', () => {
    const anchored = promoted('Root/Panel/Holder/Anchored', {
      anchorLeft: 0.5,
      anchorTop: 0.5,
      anchorRight: 0.5,
      anchorBottom: 0.5,
      offsetLeft: 0,
      offsetTop: 0,
      offsetRight: 160,
      offsetBottom: 80,
    });
    const panel = node(
      'Root/Panel',
      'Control',
      { offsetLeft: 200, offsetTop: 100, offsetRight: 600, offsetBottom: 400 },
      [anchored]
    );
    const root = node('Root', 'Control', { layoutMode: 3, anchorsPreset: 15 }, [panel]);

    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root/Panel')?.rect).toEqual({ x: 200, y: 100, w: 400, h: 300 });
    // Every edge is `offset + anchor * 0` (control.cpp:1760-1771 against a zero
    // area), so the box lands at the Node2D's own origin at its offset size.
    expect(solved.get('Root/Panel/Holder/Anchored')?.rect).toEqual({ x: 0, y: 0, w: 160, h: 80 });
  });

  it("leaves a promoted Control's OWN children anchoring against ITS rect — the zero applies one level only", () => {
    // The grandchild's direct parent IS a Control, so `get_anchorable_rect`
    // answers `Rect2(Point2(), get_size())` (control.cpp:1563-1566) again.
    const grandchild = node('Root/Holder/Promoted/Child', 'Control', {
      anchorLeft: 1,
      anchorTop: 1,
      anchorRight: 1,
      anchorBottom: 1,
      offsetLeft: -40,
      offsetTop: -20,
      offsetRight: 0,
      offsetBottom: 0,
    });
    const promotedNode = promoted(
      'Root/Holder/Promoted',
      { offsetLeft: 0, offsetTop: 0, offsetRight: 160, offsetBottom: 80 },
      [grandchild]
    );
    const root = node('Root', 'Control', { layoutMode: 3, anchorsPreset: 15 }, [promotedNode]);

    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root/Holder/Promoted')?.rect).toEqual({ x: 0, y: 0, w: 160, h: 80 });
    expect(solved.get('Root/Holder/Promoted/Child')?.rect).toEqual({ x: 120, y: 60, w: 40, h: 20 });
  });

  it('hides it from the registered MinimumSizeFn and ContainerLayoutFn of the Control above it', () => {
    // Every container's floor and arrangement pass walks `get_child(i)`
    // (`box_container.cpp:58`, `tab_container.cpp:469-481`), so neither fn may
    // see a node the walker promoted into `children` from a level below.
    const TYPE = 'TestSolverPromotionAwareContainer';
    const seenByMinimumSize: string[][] = [];
    const seenByLayout: string[][] = [];
    controlSolverRegistry.registerMinimumSize(TYPE, (n) => {
      seenByMinimumSize.push(n.children.map((c) => c.path));
      return { x: 0, y: 0 };
    });
    controlSolverRegistry.registerContainerLayout(TYPE, (n, entries) => {
      seenByLayout.push(n.children.map((c) => c.path));
      const out = new Map<string, Rect2>();
      for (const e of entries) out.set(e.node.path, { x: 0, y: 0, w: 10, h: 10 });
      return out;
    });

    const box = node('Box', TYPE, { layoutMode: 3, anchorsPreset: 15 }, [
      node('Box/Direct', 'Control', {}),
      promoted('Box/Holder/Promoted', {}),
    ]);

    solveControlTree([box], VIEWPORT, ctx());
    expect(seenByMinimumSize.every((seen) => seen.every((p) => p !== 'Box/Holder/Promoted'))).toBe(true);
    expect(seenByLayout.every((seen) => seen.every((p) => p !== 'Box/Holder/Promoted'))).toBe(true);
    expect(seenByMinimumSize[0]).toEqual(['Box/Direct']);
    expect(seenByLayout[0]).toEqual(['Box/Direct']);
  });
});

describe('solveControlTree: unregistered types are leaves with minimum size (0, 0)', () => {
  it('combinedMinimumSize is (0,0) for a type with no registration and no custom_minimum_size', () => {
    const n = node('Leaf', 'ThisTypeIsNotRegistered', {});
    expect(combinedMinimumSize(n, ctx())).toEqual({ x: 0, y: 0 });
  });

  it('combinedMinimumSize floors to custom_minimum_size even for an unregistered type', () => {
    const n = node('Leaf', 'ThisTypeIsNotRegistered', { customMinimumSize: { x: 12, y: 34 } });
    expect(combinedMinimumSize(n, ctx())).toEqual({ x: 12, y: 34 });
  });
});

describe("solveControlTree: a registered ContainerLayoutFn overrides its children's anchors", () => {
  const TYPE = 'TestSolverStackContainer';

  afterEach(() => {
    controlSolverRegistry.clear();
  });

  it("gives children rects from the container's fn instead of the free/anchor path", () => {
    // A minimal stack of full-width 10px rows, unlike what the children's own
    // anchors give, so the container function visibly wins.
    const stack: ContainerLayoutFn = (_n, children, contentRect) => {
      const out = new Map<string, Rect2>();
      children.forEach((c, i) => {
        out.set(c.node.path, { x: 0, y: i * 10, w: contentRect.w, h: 10 });
      });
      return out;
    };
    controlSolverRegistry.registerContainerLayout(TYPE, stack);

    // This child's anchors say FULL_RECT: honoured, it would be
    // (0,0,1152,648), not the container's (0,0,1152,10).
    const child0 = node('Stack/Child0', 'Control', { layoutMode: 1, anchorsPreset: 15 });
    const child1 = node('Stack/Child1', 'Control', { layoutMode: 1, anchorsPreset: 15 });
    // The container solves as a free Control, FULL_RECT, so its rect and
    // contentRect are the 1152x648 viewport.
    const root = node('Stack', TYPE, { layoutMode: 3, anchorsPreset: 15 }, [child0, child1]);

    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Stack/Child0')?.rect).toEqual({ x: 0, y: 0, w: 1152, h: 10 });
    expect(solved.get('Stack/Child1')?.rect).toEqual({ x: 0, y: 10, w: 1152, h: 10 });
  });

  it('marks a container child as reset to rotation 0 and scale 1, and a placement-only child as not', () => {
    const place: ContainerLayoutFn = (_n, children, contentRect) =>
      new Map(children.map((c) => [c.node.path, contentRect]));
    controlSolverRegistry.registerContainerLayout(TYPE, place);
    controlSolverRegistry.registerContainerLayout('Placer', (n, children, contentRect, c) => ({
      rects: place(n, children, contentRect, c) as ReadonlyMap<string, Rect2>,
      resetsChildTransform: false,
    }));

    const stack = node('Stack', TYPE, { anchorsPreset: 15 }, [node('Stack/Child', 'Control', {})]);
    const placer = node('Placer', 'Placer', { anchorsPreset: 15 }, [node('Placer/Child', 'Control', {})]);

    const solved = solveControlTree([stack, placer], VIEWPORT, ctx());
    expect(solved.get('Stack/Child')?.resetsChildTransform).toBe(true);
    expect(solved.get('Placer/Child')?.resetsChildTransform).toBe(false);
  });

  it("re-floors a container-assigned rect against the child's FULL-PRECISION minimum", () => {
    // `fit_child_in_rect` ends in `Control::set_rect`, whose `_size_changed`
    // (control.cpp:1531-1541,1760-1797, named in no container.cpp) re-floors at the
    // child's own minimum. A cell truncated to integers is smaller than a fractional
    // text minimum, and the child still renders at its minimum.
    const tinyCell: ContainerLayoutFn = (_n, children) => {
      const out = new Map<string, Rect2>();
      // Deliberately smaller than the child's minimum, and integer-truncated
      // the way grid_container.cpp's Size2i bookkeeping is.
      children.forEach((c) => out.set(c.node.path, { x: 0, y: 0, w: 100, h: 20 }));
      return out;
    };
    controlSolverRegistry.registerContainerLayout(TYPE, tinyCell);

    const child = node('Cells/Fractional', 'Control', {
      customMinimumSize: { x: 100.5, y: 20.5 },
    });
    const root = node('Cells', TYPE, { anchorsPreset: 15 }, [child]);

    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Cells/Fractional')?.rect).toEqual({ x: 0, y: 0, w: 100.5, h: 20.5 });
  });

  it('keeps an assigned rect as wide as the stored minimum of its child (control.cpp:1773-1782)', () => {
    const exactCell: ContainerLayoutFn = (_n, children) =>
      new Map(children.map((c) => [c.node.path, { x: 0.5, y: 0, w: 10.1, h: 30 }]));
    controlSolverRegistry.registerContainerLayout(TYPE, exactCell);

    const child = node('Cells/Exact', 'Control', { customMinimumSize: { x: 10.1, y: 0 }, growHorizontal: 0 });
    const root = node('Cells', TYPE, { anchorsPreset: 15 }, [child]);

    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Cells/Exact')?.rect.x).toBe(0.5);
  });

  it('gives a container the minimum its own rect stores, so a fitting child leaves no gap', () => {
    const widths: number[] = [];
    const measureWidths: ContainerLayoutFn = (_n, children, contentRect) => {
      widths.push(contentRect.w, ...children.map(({ minSize }) => minSize.x));
      return new Map();
    };
    controlSolverRegistry.registerContainerLayout(TYPE, measureWidths);

    const child = node('Cells/Fitting', 'Control', { customMinimumSize: { x: 100.7, y: 20 } });
    const root = node('Cells', TYPE, { customMinimumSize: { x: 100.7, y: 20 } }, [child]);

    solveControlTree([root], VIEWPORT, ctx());
    expect(new Set(widths)).toEqual(new Set([Math.fround(100.7)]));
  });

  it('applies the grow direction when re-flooring a container-assigned rect', () => {
    // Same re-floor, but GROW_DIRECTION_BEGIN (0) shifts the position back by
    // the whole shortfall rather than growing away from the origin.
    const tinyCell: ContainerLayoutFn = (_n, children) => {
      const out = new Map<string, Rect2>();
      children.forEach((c) => out.set(c.node.path, { x: 200, y: 100, w: 50, h: 30 }));
      return out;
    };
    controlSolverRegistry.registerContainerLayout(TYPE, tinyCell);

    const child = node('Cells/Grown', 'Control', {
      customMinimumSize: { x: 80, y: 30 },
      growHorizontal: 0,
    });
    const root = node('Cells', TYPE, { anchorsPreset: 15 }, [child]);

    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Cells/Grown')?.rect).toEqual({ x: 170, y: 100, w: 80, h: 30 });
  });

  it("recurses into a container child's OWN children against the rect the container assigned it", () => {
    const stack: ContainerLayoutFn = (_n, children, contentRect) => {
      const out = new Map<string, Rect2>();
      children.forEach((c, i) => out.set(c.node.path, { x: 0, y: i * 20, w: contentRect.w, h: 20 }));
      return out;
    };
    controlSolverRegistry.registerContainerLayout(TYPE, stack);

    const grandchild = node('Stack/Child/Grandchild', 'Control', { layoutMode: 1, anchorsPreset: 15 });
    const child = node('Stack/Child', 'Control', { layoutMode: 1, anchorsPreset: 15 }, [grandchild]);
    const root = node('Stack', TYPE, { layoutMode: 3, anchorsPreset: 15 }, [child]);

    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Stack/Child')?.rect).toEqual({ x: 0, y: 0, w: 1152, h: 20 });
    // Grandchild's FULL_RECT resolves against the 1152x20 rect the container gave Child.
    expect(solved.get('Stack/Child/Grandchild')?.rect).toEqual({ x: 0, y: 0, w: 1152, h: 20 });
  });
});

describe('solveControlTree: a registered canvas boundary (CanvasLayer)', () => {
  const BOUNDARY = 'TestCanvasBoundary';

  afterEach(() => {
    controlSolverRegistry.clear();
  });

  it('fills the rect it was handed instead of the (0,0) its absent anchors would give', () => {
    controlSolverRegistry.registerCanvasBoundary(BOUNDARY);
    const layer = node('Root/HUD', BOUNDARY, {});
    const root = node('Root', 'Control', { layoutMode: 3, anchorsPreset: 15 }, [layer]);

    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root/HUD')?.rect).toEqual({ x: 0, y: 0, w: 1152, h: 648 });
  });

  it('lets a Control under it anchor against the full rect, not a degenerate one', () => {
    controlSolverRegistry.registerCanvasBoundary(BOUNDARY);
    // anchors_preset 1 (TOP_RIGHT) + the fixture's own offsets: left = -120 + 1*1152.
    const score = node('Root/HUD/Score', 'Control', {
      anchorLeft: 1,
      anchorRight: 1,
      offsetLeft: -120,
      offsetTop: 8,
      offsetRight: -8,
      offsetBottom: 32,
    });
    const layer = node('Root/HUD', BOUNDARY, {}, [score]);
    const root = node('Root', 'Control', { layoutMode: 3, anchorsPreset: 15 }, [layer]);

    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root/HUD/Score')?.rect).toEqual({ x: 1032, y: 8, w: 112, h: 24 });
  });

  it("takes the VIEWPORT rect, not its parent Control's, and sits at the viewport origin", () => {
    // A CanvasLayer is a `Node`, so `Control::get_parent_anchorable_rect`
    // (`control.cpp:685-711`) falls back to the viewport, and a full-screen HUD
    // under an offset Panel covers the screen. The boundary's parent-relative
    // rect has a negative origin that puts it back at (0, 0).
    controlSolverRegistry.registerCanvasBoundary(BOUNDARY);
    const hud = node('Root/Panel/HUD/Hud', 'Control', { anchorsPreset: 15, anchorRight: 1, anchorBottom: 1 });
    const layer = node('Root/Panel/HUD', BOUNDARY, {}, [hud]);
    const panel = node(
      'Root/Panel',
      'Control',
      {
        offsetLeft: 100,
        offsetTop: 50,
        offsetRight: 300,
        offsetBottom: 150,
      },
      [layer]
    );
    const root = node('Root', 'Control', { layoutMode: 3, anchorsPreset: 15 }, [panel]);

    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root/Panel')?.rect).toEqual({ x: 100, y: 50, w: 200, h: 100 });
    expect(solved.get('Root/Panel/HUD')?.rect).toEqual({ x: -100, y: -50, w: 1152, h: 648 });
    expect(solved.get('Root/Panel/HUD/Hud')?.rect).toEqual({ x: 0, y: 0, w: 1152, h: 648 });
  });

  it('is unaffected by an enclosing container fn, which never owns a non-CanvasItem child', () => {
    const CONTAINER = 'TestContainerForBoundary';
    controlSolverRegistry.registerCanvasBoundary(BOUNDARY);
    controlSolverRegistry.registerContainerLayout(CONTAINER, (_n, children) => {
      const out = new Map<string, Rect2>();
      for (const c of children) out.set(c.node.path, { x: 5, y: 5, w: 10, h: 10 });
      return out;
    });

    const layer = node('Box/HUD', BOUNDARY, {});
    const box = node('Box', CONTAINER, { layoutMode: 3, anchorsPreset: 15 }, [layer]);

    const solved = solveControlTree([box], VIEWPORT, ctx());
    expect(solved.get('Box/HUD')?.rect).toEqual({ x: 0, y: 0, w: 1152, h: 648 });
  });

  describe('with a ContainerLayoutFn of its own, as PopupPanel has', () => {
    const fillBox: ContainerLayoutFn = (_n, children) =>
      new Map(children.map((c) => [c.node.path, { x: 5, y: 5, w: 10, h: 10 }]));
    const FREE_RECT = { offsetLeft: 20, offsetTop: 30, offsetRight: 60, offsetBottom: 50 };

    function solveUnderLayoutBoundary(child: SolveNode) {
      controlSolverRegistry.registerCanvasBoundary(BOUNDARY);
      controlSolverRegistry.registerContainerLayout(BOUNDARY, fillBox);
      return solveControlTree([node('Popup', BOUNDARY, {}, [child])], VIEWPORT, ctx());
    }

    it('places a direct child', () => {
      const solved = solveUnderLayoutBoundary(node('Popup/Child', 'Control', FREE_RECT));
      expect(solved.get('Popup/Child')?.rect).toEqual({ x: 5, y: 5, w: 10, h: 10 });
    });

    it('leaves a `top_level` direct child free, as `_update_child_rects` skips it (`popup.cpp:361-363`)', () => {
      const solved = solveUnderLayoutBoundary(
        node('Popup/Child', 'Control', { ...FREE_RECT, topLevel: true })
      );
      expect(solved.get('Popup/Child')?.rect).toEqual({ x: 20, y: 30, w: 40, h: 20 });
    });

    it('leaves a Control it adopted from deeper in the scene free, as it is no `get_child(i)`', () => {
      const solved = solveUnderLayoutBoundary(node('Popup/Holder/Child', 'Control', FREE_RECT));
      expect(solved.get('Popup/Holder/Child')?.rect).toEqual({ x: 20, y: 30, w: 40, h: 20 });
    });
  });
});

describe('solveControlTree: the ContainerLayoutFn solve handoff', () => {
  const channel = defineChannel<{ draggerPos: number }>('test');

  afterEach(() => {
    controlSolverRegistry.clear();
  });

  it('a MinimumSizeFn produces no handoff at all — everything one could hand over is a share', () => {
    const TYPE = 'TestBareVec2MinimumSize';
    controlSolverRegistry.registerMinimumSize(TYPE, () => ({ x: 10, y: 20 }));

    const root = node('Leaf', TYPE, {});
    const solved = solveControlTree([root], VIEWPORT, ctx());

    expect(solved.get('Leaf')?.minSize).toEqual({ x: 10, y: 20 });
    expect(solved.get('Leaf')?.meta).toBeUndefined();
  });

  it("a ContainerLayoutFn returning a bare Map (the common case) leaves the container's own SolvedControl.meta undefined", () => {
    const TYPE = 'TestBareMapContainer';
    controlSolverRegistry.registerContainerLayout(TYPE, (_n, children) => {
      const out = new Map<string, Rect2>();
      for (const c of children) out.set(c.node.path, { x: 0, y: 0, w: 10, h: 10 });
      return out;
    });

    const child = node('Root/Child', 'Control', {});
    const root = node('Root', TYPE, { anchorsPreset: 15 }, [child]);
    const solved = solveControlTree([root], VIEWPORT, ctx());

    expect(solved.get('Root')?.meta).toBeUndefined();
    expect(solved.get('Root/Child')?.rect).toEqual({ x: 0, y: 0, w: 10, h: 10 });
  });

  it("a ContainerLayoutFn's sealed value reaches the CONTAINER's own SolvedControl, not its children's", () => {
    const TYPE = 'TestMetaContainer';
    const boundary = { draggerPos: 77 };
    controlSolverRegistry.registerContainerLayout(TYPE, (_n, children) => {
      const rects = new Map<string, Rect2>();
      for (const c of children) rects.set(c.node.path, { x: 0, y: 0, w: 10, h: 10 });
      return { rects, meta: channel.seal(boundary) };
    });

    const child = node('Root/Child', 'Control', {});
    const root = node('Root', TYPE, { anchorsPreset: 15 }, [child]);
    const solved = solveControlTree([root], VIEWPORT, ctx());

    expect(channel.open(solved.get('Root')?.meta)).toBe(boundary);
    expect(solved.get('Root/Child')?.rect).toEqual({ x: 0, y: 0, w: 10, h: 10 });
    expect(solved.get('Root/Child')?.meta).toBeUndefined();
  });
});

describe('solveControlTree: a second pass for a size-dependent MinimumSizeFn (TextureRect FIT_*)', () => {
  const TYPE = 'TestTentativeRectMinimumSize';

  afterEach(() => {
    controlSolverRegistry.clear();
  });

  it('SolveContext.tentativeRect is undefined on a tree with no registered size-dependent type', () => {
    let seenTentative: Rect2 | undefined | 'never-called' = 'never-called';
    controlSolverRegistry.registerMinimumSize(TYPE, (n, c) => {
      seenTentative = c.tentativeRect?.(n);
      return { x: 0, y: 0 };
    });
    // Deliberately NOT calling registerSizeDependentMinimum(TYPE).

    const root = node('Leaf', TYPE, {});
    solveControlTree([root], VIEWPORT, ctx());

    expect(seenTentative).toBeUndefined();
  });

  it("re-solves once more when a type opts in, feeding the SECOND pass's MinimumSizeFn the FIRST pass's own resolved rect", () => {
    const seenTentative: Array<Rect2 | undefined> = [];
    controlSolverRegistry.registerMinimumSize(TYPE, (n, c) => {
      const t = c.tentativeRect?.(n);
      seenTentative.push(t);
      // First pass: no tentative rect yet, contributes nothing. Second pass:
      // floors width to double the tentative rect's own height.
      return { x: t ? t.h * 2 : 0, y: 0 };
    });
    controlSolverRegistry.registerSizeDependentMinimum(TYPE);

    // A bottom anchor of 1 sets the height to 100 whatever the width-only
    // minimum is. The width starts at 0, so only the height-derived floor
    // widens it.
    const root = node('Leaf', TYPE, { anchorBottom: 1, offsetBottom: -548 });
    const solved = solveControlTree([root], VIEWPORT, ctx());

    // Two passes ran: first with no tentative rect, second with the first's.
    expect(seenTentative).toEqual([undefined, { x: 0, y: 0, w: 0, h: 100 }]);
    // The SECOND pass's width floor (100 * 2 = 200) wins in the final result.
    expect(solved.get('Leaf')?.rect).toEqual({ x: 0, y: 0, w: 200, h: 100 });
  });

  it('gives each pass the size that the anchors give at the load, whatever the passes solve', () => {
    const seenWidths = new Set<number | undefined>();
    controlSolverRegistry.registerMinimumSize(TYPE, (n, c) => {
      if (!n.isOutOfTree) seenWidths.add(c.entered?.(n)?.extent().x);
      return { x: Math.min(300, (c.tentativeRect?.(n)?.w ?? 0) + 100), y: 0 };
    });
    controlSolverRegistry.registerSizeDependentMinimum(TYPE);

    const leaf = node('Root/Leaf', TYPE, { anchorRight: 1, offsetRight: -10 });
    const root = node('Root', 'Control', { offsetRight: 50 }, [leaf]);
    const solved = solveControlTree([root], VIEWPORT, ctx());

    expect(solved.get('Root/Leaf')?.rect.w).toBe(300);
    expect([...seenWidths]).toEqual([40]);
  });

  it('enters a Control with its minimum size out of the tree where its anchors give less', () => {
    const seen = new Set<string>();
    controlSolverRegistry.registerMinimumSize(TYPE, (n, c) => {
      const entered = n.isOutOfTree ? undefined : c.entered?.(n);
      if (entered) seen.add(JSON.stringify([entered.extent(), entered.rect()]));
      return { x: 70, y: 0 };
    });
    controlSolverRegistry.registerSizeDependentMinimum(TYPE);

    solveControlTree([node('Leaf', TYPE, { offsetRight: 50, offsetBottom: 20 })], VIEWPORT, ctx());

    expect([...seen]).toEqual([
      JSON.stringify([
        { x: 50, y: 20 },
        { x: 0, y: 0, w: 70, h: 20 },
      ]),
    ]);
  });

  it('measures how a Control enters the tree only for a minimum size that asks', () => {
    let measuredOutOfTree = 0;
    controlSolverRegistry.registerMinimumSize(TYPE, (n) => {
      if (n.isOutOfTree) measuredOutOfTree++;
      return { x: 0, y: 0 };
    });
    controlSolverRegistry.registerSizeDependentMinimum(TYPE);

    const root = node('Root', TYPE, {}, [node('Root/Leaf', TYPE, { anchorRight: 1 })]);
    solveControlTree([root], VIEWPORT, ctx());

    expect(measuredOutOfTree).toBe(0);
  });

  it('ends where the sizes go round, on a size of the round', () => {
    const minimums: number[] = [];
    controlSolverRegistry.registerMinimumSize(TYPE, (n, c) => {
      minimums.push(c.tentativeRect?.(n)?.w === 200 ? 100 : 200);
      return { x: minimums.at(-1)!, y: 0 };
    });
    controlSolverRegistry.registerSizeDependentMinimum(TYPE);

    const solved = solveControlTree([node('Leaf', TYPE, {})], VIEWPORT, ctx());

    expect(minimums).toEqual([200, 100, 200]);
    expect(solved.get('Leaf')?.rect.w).toBe(100);
  });

  it('ends for a size that every pass grows', () => {
    controlSolverRegistry.registerMinimumSize(TYPE, (n, c) => ({
      x: (c.tentativeRect?.(n)?.w ?? 0) + 10,
      y: 0,
    }));
    controlSolverRegistry.registerSizeDependentMinimum(TYPE);

    const solved = solveControlTree([node('Leaf', TYPE, {})], VIEWPORT, ctx());

    expect(solved.get('Leaf')?.rect.w).toBe(330);
  });

  it('asks again only for the minimum sizes that a rect can change', () => {
    const PLAIN = 'TestPlainMinimumSize';
    const asked: string[] = [];
    controlSolverRegistry.registerMinimumSize(PLAIN, (n, c) => {
      asked.push(n.path);
      const [child] = n.children;
      return child ? c.combinedMinimumSize(child) : { x: 7, y: 7 };
    });
    controlSolverRegistry.registerMinimumSize(TYPE, (n, c) => {
      asked.push(n.path);
      return { x: c.tentativeRect?.(n)?.h ?? 0, y: 0 };
    });
    controlSolverRegistry.registerSizeDependentMinimum(TYPE);
    const dependent = node('Root/Holder/Leaf', TYPE, { anchorBottom: 1 });
    const holder = node('Root/Holder', PLAIN, { anchorBottom: 1 }, [dependent]);
    const plain = node('Root/Plain', PLAIN, {}, [node('Root/Plain/Leaf', PLAIN, {})]);
    const root = node('Root', 'Control', { anchorBottom: 1 }, [holder, plain]);

    const solved = solveControlTree([root], VIEWPORT, ctx());

    const count = (path: string) => asked.filter((entry) => entry === path).length;
    expect(count('Root/Holder/Leaf')).toBe(2);
    expect(count('Root/Holder')).toBe(2);
    expect(count('Root/Plain')).toBe(1);
    expect(count('Root/Plain/Leaf')).toBe(1);
    expect(solved.get('Root/Holder')?.minSize).toEqual({ x: 648, y: 0 });
    expect(solved.get('Root/Plain')?.minSize).toEqual({ x: 7, y: 7 });
  });

  it('a registered type whose predicate rejects the node never triggers a second pass', () => {
    let calls = 0;
    controlSolverRegistry.registerMinimumSize(TYPE, () => {
      calls++;
      return { x: 0, y: 0 };
    });
    controlSolverRegistry.registerSizeDependentMinimum(TYPE, () => false);

    solveControlTree([node('Leaf', TYPE, {})], VIEWPORT, ctx());

    expect(calls).toBe(1);
  });

  it('a tree with the type registered but ABSENT from it never triggers a second pass', () => {
    controlSolverRegistry.registerMinimumSize(TYPE, () => ({ x: 0, y: 0 }));
    controlSolverRegistry.registerSizeDependentMinimum(TYPE);

    let calls = 0;
    const OTHER = 'TestUnrelatedType';
    controlSolverRegistry.registerMinimumSize(OTHER, () => {
      calls++;
      return { x: 1, y: 1 };
    });

    const root = node('Leaf', OTHER, {});
    solveControlTree([root], VIEWPORT, ctx());

    expect(calls).toBe(1);
  });
});

describe('solveControlTree: file-order-aware Control layout (ADR-0035, Option B)', () => {
  // ADR-0035's measured case, end to end through the solver.
  // `Control::_set_anchors_layout_preset` (control.cpp:982-1032) sets anchors then
  // offsets. A later `offset_*` (`Control::set_offset`, control.cpp:798-805)
  // overwrites the preset's, and the preset wipes an earlier one.
  it('offsets authored BEFORE anchors_preset=15 are wiped to (0, 0, 1152, 648)', () => {
    const root = orderedNode('Root', 'Control', {
      layout_mode: '3',
      offset_left: '40',
      offset_top: '40',
      offset_right: '240',
      offset_bottom: '160',
      anchors_preset: '15',
    });
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root')?.rect).toEqual({ x: 0, y: 0, w: 1152, h: 648 });
  });

  it('the SAME offsets authored AFTER anchors_preset=15 survive, landing at (40, 40, 1352, 768)', () => {
    const root = orderedNode('Root', 'Control', {
      layout_mode: '3',
      anchors_preset: '15',
      offset_left: '40',
      offset_top: '40',
      offset_right: '240',
      offset_bottom: '160',
    });
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root')?.rect).toEqual({ x: 40, y: 40, w: 1352, h: 768 });
  });

  it('anchors_preset authored BEFORE layout_mode does nothing at all — the gate reads stale state (control.cpp:991-993)', () => {
    const root = orderedNode('Root', 'Control', {
      anchors_preset: '15',
      layout_mode: '3',
    });
    const solved = solveControlTree([root], VIEWPORT, ctx());
    // The preset never ran, so anchors, offsets and grow direction stay at the
    // struct default: the (0,0,0,0) rect of TOP_LEFT (preset 0).
    expect(solved.get('Root')?.rect).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  it('a merged-instance-root node (rawPropertiesOrderReliable: false) falls back to the editor-save-order assumption', () => {
    // The "before" bag, flagged unreliable: no file-order replay, so the
    // explicit offsets win per side, as `resolveOffsets` gives.
    const heading: ParsedHeading = { type: 'node', attributes: { name: 'Root', type: 'Control' } };
    const rawProperties = {
      layout_mode: '3',
      offset_left: '40',
      offset_top: '40',
      offset_right: '240',
      offset_bottom: '160',
      anchors_preset: '15',
    };
    const tscnNode: TscnNode = {
      name: 'Root',
      type: 'Control',
      children: [],
      properties: parseControl(heading, rawProperties),
      rawProperties,
      rawPropertiesOrderReliable: false,
    };
    const root: SolveNode = { ...solveNode(), path: 'Root', node: tscnNode, children: [] };

    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root')?.rect).toEqual({ x: 40, y: 40, w: 1352, h: 768 });
  });

  it('a hand-built node with no order flag also falls back (no order to read)', () => {
    // `node()` leaves rawPropertiesOrderReliable unset, the shape every other test
    // in this file uses.
    const root = node('Root', 'Control', {
      layoutMode: 3,
      offsetLeft: 40,
      offsetTop: 40,
      offsetRight: 240,
      offsetBottom: 160,
      anchorsPreset: 15,
    });
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Root')?.rect).toEqual({ x: 40, y: 40, w: 1352, h: 768 });
  });
});

/**
 * `Control::_size_changed`'s RTL mirror (`scene/gui/control.cpp:1785-1787`):
 * `x = parent_rect.size.x + 2 * parent_rect.position.x - x - w`. The anchorable
 * rect starts at the origin (`control.cpp:1563-1566`), so the position term is zero.
 */
describe('solveControlTree: RTL mirrors a free Control inside its parent', () => {
  afterEach(() => {
    controlSolverRegistry.clear();
  });

  it('mirrors a viewport-anchored rect about the viewport centre', () => {
    // 1152 + 0 - 64 - 400 = 688.
    const root: SolveNode = {
      ...node('Bar', 'Control', { offsetLeft: 64, offsetTop: 48, offsetRight: 464, offsetBottom: 128 }),
      rtl: true,
    };
    expect(solveControlTree([root], VIEWPORT, ctx()).get('Bar')?.rect).toEqual({
      x: 688,
      y: 48,
      w: 400,
      h: 80,
    });
  });

  it('leaves the same rect alone under LTR', () => {
    const root = node('Bar', 'Control', {
      offsetLeft: 64,
      offsetTop: 48,
      offsetRight: 464,
      offsetBottom: 128,
    });
    expect(solveControlTree([root], VIEWPORT, ctx()).get('Bar')?.rect).toEqual({
      x: 64,
      y: 48,
      w: 400,
      h: 80,
    });
  });

  it("mirrors a nested Control inside its PARENT's width, not the viewport's", () => {
    // The parent is LTR at (100, 0, 400, 200); the child is RTL at offsets
    // 10..110 inside it, so 400 - 10 - 100 = 290.
    const child: SolveNode = {
      ...node('Panel/Inner', 'Control', { offsetLeft: 10, offsetTop: 5, offsetRight: 110, offsetBottom: 55 }),
      rtl: true,
    };
    const root = node(
      'Panel',
      'Control',
      { offsetLeft: 100, offsetTop: 0, offsetRight: 500, offsetBottom: 200 },
      [child]
    );
    const solved = solveControlTree([root], VIEWPORT, ctx());
    expect(solved.get('Panel')?.rect).toEqual({ x: 100, y: 0, w: 400, h: 200 });
    expect(solved.get('Panel/Inner')?.rect).toEqual({ x: 290, y: 5, w: 100, h: 50 });
  });

  it('mirrors AFTER the width is floored at the minimum, so the shortfall grows leftward', () => {
    // `_size_changed` runs the h_grow floor at `:1775-1783` and the mirror at
    // `:1785-1787`. GROW_DIRECTION_END leaves the position alone, so the
    // pre-mirror rect is (64, 200) and the mirror gives 1152 - 64 - 200 = 888.
    const root: SolveNode = {
      ...node('Bar', 'Control', {
        offsetLeft: 64,
        offsetTop: 0,
        offsetRight: 164,
        offsetBottom: 40,
        customMinimumSize: { x: 200, y: 40 },
      }),
      rtl: true,
    };
    expect(solveControlTree([root], VIEWPORT, ctx()).get('Bar')?.rect).toEqual({
      x: 888,
      y: 0,
      w: 200,
      h: 40,
    });
  });
});

/**
 * A container child never moves under RTL when it fits: `fit_child_in_rect`
 * ends at `set_rect` (`container.cpp:126`), whose `_compute_offsets`
 * un-mirrors the x it was handed (`control.cpp:906-909`) so that
 * `_size_changed`'s mirror puts it straight back.
 */
describe('solveControlTree: RTL round-trips a container-assigned rect', () => {
  const TYPE = 'TestSolverRtlContainer';

  afterEach(() => {
    controlSolverRegistry.clear();
  });

  /** Hands every child the same fixed rect, so the solve under test is the re-floor alone. */
  function registerCell(cell: Rect2) {
    const layout: ContainerLayoutFn = (_n, children) => {
      const out = new Map<string, Rect2>();
      children.forEach((c) => out.set(c.node.path, cell));
      return out;
    };
    controlSolverRegistry.registerContainerLayout(TYPE, layout);
  }

  it('keeps a fitting child exactly where the container put it', () => {
    registerCell({ x: 10, y: 0, w: 120, h: 20 });
    const child: SolveNode = { ...node('Box/Child', 'Control', {}), rtl: true };
    const root: SolveNode = {
      ...node('Box', TYPE, { offsetLeft: 0, offsetTop: 0, offsetRight: 400, offsetBottom: 200 }, [child]),
      rtl: true,
    };
    expect(solveControlTree([root], VIEWPORT, ctx()).get('Box/Child')?.rect).toEqual({
      x: 10,
      y: 0,
      w: 120,
      h: 20,
    });
  });

  it('mirrors the grow direction when the child outgrows its cell', () => {
    // Container 400 wide, cell (10, 50) wide, child minimum 80.
    // `_compute_offsets` stores x' = 340, the GROW_END floor widens to 80, and the
    // mirror gives 400 - 340 - 80 = -20: the right edge stays at the cell's.
    registerCell({ x: 10, y: 0, w: 50, h: 20 });
    const rtlChild: SolveNode = {
      ...node('Box/Child', 'Control', { customMinimumSize: { x: 80, y: 20 } }),
      rtl: true,
    };
    const rtlRoot: SolveNode = {
      ...node('Box', TYPE, { offsetLeft: 0, offsetTop: 0, offsetRight: 400, offsetBottom: 200 }, [rtlChild]),
      rtl: true,
    };
    expect(solveControlTree([rtlRoot], VIEWPORT, ctx()).get('Box/Child')?.rect).toEqual({
      x: -20,
      y: 0,
      w: 80,
      h: 20,
    });

    const ltrChild = node('Box2/Child', 'Control', { customMinimumSize: { x: 80, y: 20 } });
    const ltrRoot = node('Box2', TYPE, { offsetLeft: 0, offsetTop: 0, offsetRight: 400, offsetBottom: 200 }, [
      ltrChild,
    ]);
    expect(solveControlTree([ltrRoot], VIEWPORT, ctx()).get('Box2/Child')?.rect).toEqual({
      x: 10,
      y: 0,
      w: 80,
      h: 20,
    });
  });
});
