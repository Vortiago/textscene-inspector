/**
 * Tests the ScrollContainer solve against `scene/gui/scroll_container.cpp`,
 * `scene/gui/scroll_bar.cpp` and `scene/gui/range.cpp`. Children use
 * `custom_minimum_size` where the fixture's Labels are not needed, so a
 * font-metric regression cannot show as a layout one.
 */
import { describe, expect, it } from 'vitest';
import type { ControlProperties } from '../control/types';
import type { ScrollContainerProperties } from './types';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import {
  createSolveContext,
  normalizeContainerLayoutResult,
  solveControlTree,
} from '../../../../r3f/controls/native/controlRectSolver';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import {
  isScrollContainerSizeDependent,
  scrollContainerMinimumSize,
  scrollContainerLayout,
  scrollContainerScrollBars,
  scrollContainerLayoutChannel,
  scrollContainerTextureSlots,
} from './nativeSolver';
import { controlNode, solveNode, withThemeItems } from '../../../../r3f/controls/native/testing/solveNode';
import { sizedIcon } from '../../../../r3f/controls/native/testing/ownIcon';
import { ScrollMode } from '../../../../godot/scene/gui';

/** The child-rects half of `scrollContainerLayout`. */
function layoutRects(...args: Parameters<typeof scrollContainerLayout>): ReadonlyMap<string, Rect2> {
  return normalizeContainerLayoutResult(scrollContainerLayout(...args)).rects;
}

const THEME = nativeTheme(1);
// A scrollbar's thickness is 2 * contentMargin = 8 at scale 1 (scroll_bar.cpp::get_minimum_size).
const THICKNESS = 8;

function ctx() {
  return createSolveContext(THEME);
}

function leaf(name: string, props: Partial<ControlProperties> = {}): SolveNode {
  return withThemeItems({
    ...solveNode(),
    path: name,
    node: controlNode(name, 'Control', { name, ...props }),
  });
}

function scrollContainer(
  props: Partial<ScrollContainerProperties>,
  children: SolveNode[],
  overrides: Partial<SolveNode> = {}
): SolveNode {
  return withThemeItems({
    ...solveNode(),
    path: 'Scroll',
    node: controlNode('Scroll', 'ScrollContainer', { name: 'Scroll', ...props }),
    children,
    ...overrides,
  });
}

describe('scrollContainerMinimumSize (scene/gui/scroll_container.cpp::get_minimum_size)', () => {
  it('is (0,0) with both axes AUTO, regardless of child size (own size floors it later, not here)', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 500, y: 900 } });
    const n = scrollContainer({}, [child]);
    expect(scrollContainerMinimumSize(n, ctx())).toEqual({ x: 0, y: 0 });
  });

  it('floors X to the largest child minimum when horizontal scrolling is DISABLED', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 120, y: 90 } });
    const n = scrollContainer({ horizontalScrollMode: 0 }, [child]);
    expect(scrollContainerMinimumSize(n, ctx())).toEqual({ x: 120, y: 0 });
  });

  it('adds the OTHER axis scrollbar thickness when it is SHOW_ALWAYS/RESERVE (scroll_container.cpp:59-62)', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 120, y: 90 } });
    const n = scrollContainer({ horizontalScrollMode: 0, verticalScrollMode: 2 }, [child]);
    expect(scrollContainerMinimumSize(n, ctx())).toEqual({ x: 120 + THICKNESS, y: 0 });
  });

  it('does the symmetric thing on Y when vertical scrolling is DISABLED', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 50, y: 4000 } });
    const n = scrollContainer({ verticalScrollMode: 0, horizontalScrollMode: 4 }, [child]);
    // horizontal_scroll_mode = RESERVE(4) also adds the reservation term.
    expect(scrollContainerMinimumSize(n, ctx())).toEqual({ x: 0, y: 4000 + THICKNESS });
  });

  it('takes the componentwise MAX of every visible child, ignoring a hidden one', () => {
    const a = leaf('Scroll/A', { customMinimumSize: { x: 100, y: 10 } });
    const b = leaf('Scroll/B', { customMinimumSize: { x: 30, y: 80 } });
    const hidden = leaf('Scroll/C', { customMinimumSize: { x: 999, y: 999 }, visible: false });
    const n = scrollContainer({ horizontalScrollMode: 0, verticalScrollMode: 0 }, [a, b, hidden]);
    expect(scrollContainerMinimumSize(n, ctx())).toEqual({ x: 100, y: 80 });
  });
});

describe('scrollContainerMinimumSize beside an AUTO bar (scroll_container.cpp:57-71)', () => {
  const child = leaf('Scroll/Child', { customMinimumSize: { x: 80, y: 300 } });
  const minimumAt = (n: SolveNode, w: number, h: number) =>
    scrollContainerMinimumSize(n, { ...ctx(), tentativeRect: () => ({ x: 0, y: 0, w, h }) });
  const separated = { constants: { scrollbar_h_separation: 20, scrollbar_v_separation: 20 } };

  it('adds the vertical bar to the width while the content is higher than the container', () => {
    const n = scrollContainer({ horizontalScrollMode: 0 }, [child]);
    expect(minimumAt(n, 10, 110)).toEqual({ x: 80 + THICKNESS, y: 0 });
    expect(minimumAt(n, 10, 300)).toEqual({ x: 80, y: 0 });
  });

  it('adds the horizontal bar to the height while the content is wider than the container', () => {
    const n = scrollContainer({ verticalScrollMode: 0 }, [child]);
    expect(minimumAt(n, 70, 10)).toEqual({ x: 0, y: 300 + THICKNESS });
    expect(minimumAt(n, 80, 10)).toEqual({ x: 0, y: 300 });
  });

  it('adds the separation of the bar', () => {
    const wide = scrollContainer({ horizontalScrollMode: 0 }, [child], separated);
    const tall = scrollContainer({ verticalScrollMode: 0 }, [child], separated);
    expect(minimumAt(wide, 10, 110)).toEqual({ x: 80 + THICKNESS + 20, y: 0 });
    expect(minimumAt(tall, 70, 10)).toEqual({ x: 0, y: 300 + THICKNESS + 20 });
  });

  it('compares the whole size, not the size inside the focus margins (scroll_container.cpp:55)', () => {
    const n = scrollContainer({ horizontalScrollMode: 0, drawFocusBorder: true }, [child]);
    const { left, right, top, bottom } = n.styleBoxes.focus!.contentMargin;
    expect(minimumAt(n, 10, 300)).toEqual({ x: 80 + left + right, y: top + bottom });
  });

  describe('before a pass has solved it', () => {
    const entersAt = (n: SolveNode, x: number, y: number) => {
      const entered = () => ({
        extent: () => ({ x, y }),
        rect: () => {
          throw new Error('expected no child measured for the size on entry, found the rect read');
        },
      });
      return scrollContainerMinimumSize(n, { ...ctx(), entered });
    };

    it('compares the size its anchors and offsets give', () => {
      const n = scrollContainer({ horizontalScrollMode: 0 }, [child]);
      expect(entersAt(n, 0, 299)).toEqual({ x: 80 + THICKNESS, y: 0 });
      expect(entersAt(n, 0, 300)).toEqual({ x: 80, y: 0 });
    });

    // `control.cpp:1744`
    it('raises that size to custom_minimum_size', () => {
      const wide = scrollContainer({ horizontalScrollMode: 0, customMinimumSize: { x: 0, y: 300 } }, [child]);
      const tall = scrollContainer({ verticalScrollMode: 0, customMinimumSize: { x: 80, y: 0 } }, [child]);
      expect(entersAt(wide, 0, 0)).toEqual({ x: 80, y: 0 });
      expect(entersAt(tall, 0, 0)).toEqual({ x: 0, y: 300 });
    });

    // `scroll_container.cpp:74`
    it('raises that size to its margins', () => {
      const flat = leaf('Scroll/Child', { customMinimumSize: { x: 80, y: 1 } });
      const n = scrollContainer({ horizontalScrollMode: 0, drawFocusBorder: true }, [flat]);
      const { left, right, top, bottom } = n.styleBoxes.focus!.contentMargin;
      expect(top + bottom).toBeGreaterThan(1);
      expect(entersAt(n, 0, 0)).toEqual({ x: 80 + left + right, y: top + bottom });
    });
  });

  it('never adds a SHOW_NEVER bar', () => {
    const n = scrollContainer({ horizontalScrollMode: 0, verticalScrollMode: 3 }, [child]);
    expect(minimumAt(n, 10, 110)).toEqual({ x: 80, y: 0 });
  });
});

// scroll_container.cpp:57-72
describe('isScrollContainerSizeDependent', () => {
  const { DISABLED, AUTO, SHOW_ALWAYS, SHOW_NEVER, RESERVE } = ScrollMode;
  const readsSize = (horizontalScrollMode?: number, verticalScrollMode?: number) =>
    isScrollContainerSizeDependent(scrollContainer({ horizontalScrollMode, verticalScrollMode }, []));

  it('holds where one axis is DISABLED and the other is AUTO, stored or by default', () => {
    expect(readsSize(DISABLED, AUTO)).toBe(true);
    expect(readsSize(AUTO, DISABLED)).toBe(true);
    expect(readsSize(DISABLED)).toBe(true);
    expect(readsSize(undefined, DISABLED)).toBe(true);
  });

  it('is false where no axis is DISABLED, and where both are', () => {
    expect(readsSize()).toBe(false);
    expect(readsSize(AUTO, SHOW_ALWAYS)).toBe(false);
    expect(readsSize(DISABLED, DISABLED)).toBe(false);
  });

  it.each([SHOW_ALWAYS, SHOW_NEVER, RESERVE])(
    'is false beside a bar of mode %i, which no size decides',
    (mode) => {
      expect(readsSize(DISABLED, mode)).toBe(false);
      expect(readsSize(mode, DISABLED)).toBe(false);
    }
  );
});

describe('scrollContainerScrollBars (scroll_container.cpp::_update_scrollbars/_update_scrollbar_position, scroll_bar.cpp)', () => {
  const OWN_RECT: Rect2 = { x: 0, y: 0, w: 300, h: 200 };

  it('shows neither bar and reserves nothing when content fits both axes', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 100, y: 100 } });
    const n = scrollContainer({}, [child]);
    const out = scrollContainerScrollBars(n, ctx(), OWN_RECT);
    expect(out.horizontal.visible).toBe(false);
    expect(out.vertical.visible).toBe(false);
    expect(out.contentSize).toEqual({ x: 300, y: 200 });
  });

  it('shows only the vertical bar on vertical-only overflow (AUTO), reserving its thickness', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 120, y: 500 } });
    const n = scrollContainer({}, [child]); // both AUTO (default)
    const out = scrollContainerScrollBars(n, ctx(), OWN_RECT);
    expect(out.horizontal.visible).toBe(false);
    expect(out.vertical.visible).toBe(true);
    // reserve_vscroll = true; h reservation false (h not visible/RESERVE).
    expect(out.contentSize).toEqual({ x: 300 - THICKNESS, y: 200 });
    // v_scroll's own rect: right-aligned strip, full height (h bar invisible).
    expect(out.vertical.rect).toEqual({ x: 300 - THICKNESS, y: 0, w: THICKNESS, h: 200 });
  });

  it("dodges the OTHER bar's thickness in its own rect only when that bar is VISIBLE, not merely reserved", () => {
    // vertical_scroll_mode = RESERVE with content that fits: v_scroll stays
    // invisible, as AUTO would, yet reserves content width
    // (scroll_container.cpp:592-593 / 351,357-363).
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 500, y: 100 } }); // h overflows
    const n = scrollContainer({ verticalScrollMode: 4 }, [child]);
    const out = scrollContainerScrollBars(n, ctx(), OWN_RECT);
    expect(out.vertical.visible).toBe(false);
    expect(out.horizontal.visible).toBe(true);
    // h_scroll's own rect uses vmin = v_scroll.is_visible() ? own min : 0 = 0,
    // so it spans the FULL own width even though content width is reserved.
    expect(out.horizontal.rect).toEqual({ x: 0, y: 200 - THICKNESS, w: 300, h: THICKNESS });
    // Content width IS reserved (RESERVE mode), independent of h_scroll's own rect.
    expect(out.contentSize).toEqual({ x: 300 - THICKNESS, y: 200 - THICKNESS });
  });

  it('SHOW_ALWAYS displays a bar even when content does not overflow, with a zero grabber size at zero range', () => {
    const n = scrollContainer({ verticalScrollMode: 2 }, []); // no children at all
    const out = scrollContainerScrollBars(n, ctx(), OWN_RECT);
    expect(out.vertical.visible).toBe(true);
    // get_grabber_size(): "if (range <= 0) return 0" (scroll_bar.cpp:481-483).
    expect(out.vertical.grabberRect).toEqual({ x: 0, y: 0, w: THICKNESS, h: 0 });
  });

  it("clamps page to the range (Range::set_page's own CLAMP), matching the real engine's fixture numbers", () => {
    // scenes/fixtures/unit-scroll-container.tscn: rect (16,16,1120,616), Content
    // min (399,800). h_scroll is invisible with max=399 and page=399, clamped
    // from 1120-8 = 1112. v_scroll is visible with max=800 and page=616, the
    // full height.
    const child = leaf('Scroll/Content', { customMinimumSize: { x: 399, y: 800 } });
    const n = scrollContainer({}, [child]);
    const rect: Rect2 = { x: 16, y: 16, w: 1120, h: 616 };
    const out = scrollContainerScrollBars(n, ctx(), rect);
    expect(out.horizontal.visible).toBe(false);
    expect(out.vertical.visible).toBe(true);
    expect(out.vertical.rect).toEqual({ x: 1112, y: 0, w: 8, h: 616 });
    // area_size = 616 - 8 = 608; grabber_size = page/range*area + thickness
    // = 616/800*608 + 8 = 476.16 (measured boundary: between local y 475-476).
    expect(out.vertical.grabberRect.h).toBeCloseTo(476.16, 6);
    expect(out.vertical.grabberRect).toEqual({ x: 0, y: 0, w: 8, h: out.vertical.grabberRect.h });
  });

  it('offsets the grabber by area_size * get_as_ratio() when the content is scrolled', () => {
    const child = leaf('Scroll/Content', { customMinimumSize: { x: 0, y: 800 } });
    const n = scrollContainer({ scrollVertical: 200 }, [child]);
    const rect: Rect2 = { x: 0, y: 0, w: 300, h: 200 };
    const out = scrollContainerScrollBars(n, ctx(), rect);
    // range=800, area=200-8=192; ratio=clamp(200/800,0,1)=0.25; offset=192*0.25=48.
    expect(out.vertical.grabberRect.y).toBeCloseTo(48, 6);
  });

  it('never lets an over-range authored offset push the grabber past the end of its track', () => {
    // The grabber's ratio reads the settled value, so its far edge lands on
    // the track's: offset = area * (600/800) = 144, size = 200/800 * 192 + 8 =
    // 56, and 144 + 56 = 200, the bar's length.
    const child = leaf('Scroll/Content', { customMinimumSize: { x: 0, y: 800 } });
    const n = scrollContainer({ scrollVertical: 5000 }, [child]);
    const out = scrollContainerScrollBars(n, ctx(), { x: 0, y: 0, w: 300, h: 200 });
    expect(out.vertical.grabberRect.y).toBeCloseTo(144, 6);
    expect(out.vertical.grabberRect.y + out.vertical.grabberRect.h).toBeCloseTo(out.vertical.rect.h, 6);
  });

  it('keeps a fractional bar rect at FULL precision — the whole-pixel snap belongs to the drawn transform, not the solve', () => {
    // `Control::_update_canvas_item_transform` floors only the canvas item's
    // translation, so `get_rect()` keeps the half pixel that the reservation
    // arithmetic reads.
    const child = leaf('Scroll/Content', { customMinimumSize: { x: 1200, y: 900 } });
    const n = scrollContainer({}, [child]);
    const out = scrollContainerScrollBars(n, ctx(), { x: 0, y: 0, w: 900.5, h: 600.5 });
    expect(out.horizontal.rect).toEqual({ x: 0, y: 592.5, w: 892.5, h: 8 });
    expect(out.vertical.rect).toEqual({ x: 892.5, y: 0, w: 8, h: 592.5 });
    expect(out.contentSize).toEqual({ x: 892.5, y: 592.5 });
  });
});

describe('scrollContainerLayout (scroll_container.cpp::_reposition_children)', () => {
  const RECT: Rect2 = { x: 0, y: 0, w: 300, h: 200 };

  it('sizes a non-EXPAND child to its own minimum, unaffected by the container size', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 399, y: 800 } });
    const n = scrollContainer({}, [child]);
    const children = [{ node: child, minSize: { x: 399, y: 800 } }];
    const out = layoutRects(n, children, RECT, ctx());
    expect(out.get('Scroll/Child')).toEqual({ x: 0, y: 0, w: 399, h: 800 });
  });

  it('stretches an EXPAND child to the content viewport when the container is bigger than its minimum', () => {
    const child = leaf('Scroll/Child', {
      customMinimumSize: { x: 50, y: 50 },
      sizeFlagsHorizontal: 3, // FILL|EXPAND
      sizeFlagsVertical: 3,
    });
    const n = scrollContainer({}, [child]);
    const children = [{ node: child, minSize: { x: 50, y: 50 } }];
    const out = layoutRects(n, children, RECT, ctx());
    // No scrollbar shows (child's minimum fits both axes): contentSize = own rect.
    expect(out.get('Scroll/Child')).toEqual({ x: 0, y: 0, w: 300, h: 200 });
  });

  it('shrinks the EXPAND target when a scrollbar is reserved on that axis (child overflows vertically)', () => {
    const child = leaf('Scroll/Child', {
      customMinimumSize: { x: 50, y: 500 },
      sizeFlagsHorizontal: 3,
      sizeFlagsVertical: 1, // FILL only on Y: height stays at its own minimum
    });
    const n = scrollContainer({}, [child]);
    const children = [{ node: child, minSize: { x: 50, y: 500 } }];
    const out = layoutRects(n, children, RECT, ctx());
    // vertical overflow (500 > 200) shows the v-bar, reserving 8px of width.
    expect(out.get('Scroll/Child')).toEqual({ x: 0, y: 0, w: 300 - 8, h: 500 });
  });

  it('shifts the child by the NEGATIVE authored scroll offset (scroll_container.cpp:372)', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 50, y: 800 } });
    const n = scrollContainer({ scrollVertical: 200 }, [child]);
    const children = [{ node: child, minSize: { x: 50, y: 800 } }];
    const out = layoutRects(n, children, RECT, ctx());
    expect(out.get('Scroll/Child')).toEqual({ x: 0, y: -200, w: 50, h: 800 });
  });

  it('settles an authored offset past `max - page` AT `max - page`, never further', () => {
    // `Range::_calc_value` (`range.cpp:191-193`) pins a value above `max - page`.
    // `_update_scrollbars` (`:598-599`) sets max and page, and both setters re-run
    // `set_value(val)` (`range.cpp`), so late sizes still clamp. Godot settles
    // an authored 5000 at 600.
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 50, y: 800 } });
    const n = scrollContainer({ scrollVertical: 5000 }, [child]);
    const children = [{ node: child, minSize: { x: 50, y: 800 } }];
    const out = layoutRects(n, children, RECT, ctx());
    // max 800 - page 200 = 600, so the child's last row sits on the viewport's.
    expect(out.get('Scroll/Child')).toEqual({ x: 0, y: -600, w: 50, h: 800 });
  });

  it('ignores an authored offset entirely when the content does not overflow', () => {
    // `Range::set_page` clamps page to `max - min` (`range.cpp:254-256`), so a
    // viewport wider than the content settles every offset at 0. In Godot,
    // `scroll_horizontal = 30` and `scroll_vertical = 70` on a 300x200
    // container with a 50x50 child both read back 0.
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 50, y: 50 } });
    const n = scrollContainer({ scrollHorizontal: 30, scrollVertical: 70 }, [child]);
    const children = [{ node: child, minSize: { x: 50, y: 50 } }];
    const out = layoutRects(n, children, RECT, ctx());
    expect(out.get('Scroll/Child')).toEqual({ x: 0, y: 0, w: 50, h: 50 });
  });

  it('lays out every visible child against the SAME content rect (multiple children is a misconfiguration Godot warns about but still lays out)', () => {
    const a = leaf('Scroll/A', { customMinimumSize: { x: 10, y: 10 } });
    const b = leaf('Scroll/B', { customMinimumSize: { x: 20, y: 20 } });
    const n = scrollContainer({}, [a, b]);
    const children = [
      { node: a, minSize: { x: 10, y: 10 } },
      { node: b, minSize: { x: 20, y: 20 } },
    ];
    const out = layoutRects(n, children, RECT, ctx());
    expect(out.get('Scroll/A')).toEqual({ x: 0, y: 0, w: 10, h: 10 });
    expect(out.get('Scroll/B')).toEqual({ x: 0, y: 0, w: 20, h: 20 });
  });
});

describe('scrollContainerLayout — the sealed solve handoff carries the FULL ScrollContainerLayout', () => {
  const RECT: Rect2 = { x: 0, y: 0, w: 300, h: 200 };

  it('seals the SAME object scrollContainerScrollBars would compute for this node/ctx/rect — not a re-derivation', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 120, y: 500 } });
    const n = scrollContainer({}, [child]);
    const children = [{ node: child, minSize: { x: 120, y: 500 } }];
    const solveCtx = ctx();

    const result = scrollContainerLayout(n, children, RECT, solveCtx);
    const expected = scrollContainerScrollBars(n, solveCtx, RECT);

    expect(result).not.toBeInstanceOf(Map);
    expect(scrollContainerLayoutChannel.open(normalizeContainerLayoutResult(result).meta)).toEqual(expected);
  });
});

// The rect, page and ratio values come from `scenes/fixtures/unit-scroll-container.tscn`
// in a 1152x648 `SubViewport`, read from `get_rect()` and each bar's `Range`.
// `pnpm ref:godot scenes/fixtures/unit-scroll-container.tscn --mode 2d --probe x,y`
// puts the grabber edge at local y (475,476), formula 476.16.
describe('wired through the registry + full solve, against the real fixture numbers', () => {
  const TYPE = 'ScrollContainer';

  it('reproduces scenes/fixtures/unit-scroll-container.tscn: Content stays at its natural (399,800) rect', () => {
    controlSolverRegistry.registerMinimumSize(TYPE, scrollContainerMinimumSize);
    controlSolverRegistry.registerContainerLayout(TYPE, scrollContainerLayout);
    try {
      const content: SolveNode = withThemeItems({
        ...solveNode(),
        path: 'Root/ScrollContainer/Content',
        node: controlNode('Content', 'VBoxContainer', {
          name: 'Content',
          customMinimumSize: { x: 399, y: 800 },
        }),
      });
      const scroll: SolveNode = withThemeItems({
        ...solveNode(),
        path: 'Root/ScrollContainer',
        node: controlNode('ScrollContainer', TYPE, {
          name: 'ScrollContainer',
          anchorsPreset: 15,
          anchorRight: 1,
          anchorBottom: 1,
          offsetLeft: 16,
          offsetTop: 16,
          offsetRight: -16,
          offsetBottom: -16,
        }),
        children: [content],
      });
      const root: SolveNode = withThemeItems({
        ...solveNode(),
        path: 'Root',
        node: controlNode('Root', 'Control', {
          name: 'Root',
          anchorsPreset: 15,
          anchorRight: 1,
          anchorBottom: 1,
        }),
        children: [scroll],
      });

      const viewport: Rect2 = { x: 0, y: 0, w: 1152, h: 648 };
      const solved = solveControlTree([root], viewport, ctx());
      expect(solved.get('Root/ScrollContainer')?.rect).toEqual({ x: 16, y: 16, w: 1120, h: 616 });
      expect(solved.get('Root/ScrollContainer/Content')?.rect).toEqual({ x: 0, y: 0, w: 399, h: 800 });
    } finally {
      controlSolverRegistry.clear();
    }
  });
});

describe('ScrollContainer under RTL', () => {
  const OWN_RECT: Rect2 = { x: 0, y: 0, w: 300, h: 200 };

  it('puts the vertical bar on the leading (left) edge and shortens the horizontal bar from the left (scroll_container.cpp:297-305, control.cpp:1785-1787)', () => {
    // Both bars are anchored children, so `Control::_size_changed` mirrors each
    // one's rect against the container width. LTR the v bar spans
    // [300-8, 300] and the h bar [0, 300-8]; RTL is the mirror of both.
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 500, y: 500 } });
    const n = { ...scrollContainer({}, [child]), rtl: true };
    const out = scrollContainerScrollBars(n, ctx(), OWN_RECT);
    expect(out.vertical.visible).toBe(true);
    expect(out.horizontal.visible).toBe(true);
    expect(out.vertical.rect).toEqual({ x: 0, y: 0, w: THICKNESS, h: 200 - THICKNESS });
    expect(out.horizontal.rect).toEqual({
      x: THICKNESS,
      y: 200 - THICKNESS,
      w: 300 - THICKNESS,
      h: THICKNESS,
    });
  });

  it('offsets the content past the reserved vertical strip (scroll_container.cpp:350,357-363)', () => {
    // `if (reserve_vscroll) { size.x -= width; if (rtl) ofs.x += width; }`,
    // then `r.position += ofs`. The child is not mirrored again: Godot reaches
    // it through `fit_child_in_rect`/`set_rect`, whose `_compute_offsets`
    // un-mirrors exactly what `_size_changed` mirrors back.
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 100, y: 500 } });
    const n = { ...scrollContainer({}, [child]), rtl: true };
    const out = layoutRects(n, [{ node: child, minSize: { x: 100, y: 500 } }], OWN_RECT, ctx());
    expect(out.get('Scroll/Child')).toEqual({ x: THICKNESS, y: 0, w: 100, h: 500 });
  });

  it('leaves the content at the origin when no vertical strip is reserved (scroll_container.cpp:357)', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 500, y: 100 } });
    const n = { ...scrollContainer({}, [child]), rtl: true };
    const out = layoutRects(n, [{ node: child, minSize: { x: 500, y: 100 } }], OWN_RECT, ctx());
    expect(out.get('Scroll/Child')).toEqual({ x: 0, y: 0, w: 500, h: 100 });
  });

  it("hands its own rtl to fit_child_in_rect, so a non-FILL child sits at the content strip's trailing edge (container.cpp:99,109)", () => {
    const child = leaf('Scroll/Child', {
      customMinimumSize: { x: 40, y: 20 },
      sizeFlagsHorizontal: 2, // EXPAND without FILL
      sizeFlagsVertical: 0,
    });
    const n = { ...scrollContainer({}, [child]), rtl: true };
    const out = layoutRects(n, [{ node: child, minSize: { x: 40, y: 20 } }], OWN_RECT, ctx());
    // EXPAND stretches the rect to the 300-wide content viewport (no bar
    // shows), then fit_child_in_rect drops it back to 40 at 300 - 40.
    expect(out.get('Scroll/Child')).toEqual({ x: 260, y: 0, w: 40, h: 20 });
  });
});

describe('ScrollContainer scrollbar_h_separation and scrollbar_v_separation', () => {
  const OWN_RECT: Rect2 = { x: 0, y: 0, w: 300, h: 200 };
  const SHOW_BOTH = { horizontalScrollMode: 2, verticalScrollMode: 2 };
  const separated = (h: number, v: number) => ({
    constants: { scrollbar_h_separation: h, scrollbar_v_separation: v },
  });

  /** The rect of a child that fills and expands beside both bars. */
  function filledRect(overrides: Partial<SolveNode>): Rect2 {
    const child = leaf('Scroll/Child', { sizeFlagsHorizontal: 3, sizeFlagsVertical: 3 });
    const n = scrollContainer(SHOW_BOTH, [child], overrides);
    const children = [{ node: child, minSize: { x: 0, y: 0 } }];
    return layoutRects(n, children, OWN_RECT, ctx()).get('Scroll/Child')!;
  }

  it.each([
    [10, 20],
    [-4, -6],
  ])(
    'keeps h %i beside the vertical bar and v %i above the horizontal one (scroll_container.cpp:354,358)',
    (h, v) => {
      const size = { w: 300 - THICKNESS - h, h: 200 - THICKNESS - v };
      expect(filledRect(separated(h, v))).toEqual({ x: 0, y: 0, ...size });
    }
  );

  it('moves the child past the bar and its separation under RTL (scroll_container.cpp:357-363)', () => {
    expect(filledRect({ ...separated(10, 20), rtl: true }).x).toBe(THICKNESS + 10);
  });

  it('moves neither bar (scroll_container.cpp:284-308)', () => {
    const bars = (overrides: Partial<SolveNode>) => {
      const { horizontal, vertical } = scrollContainerScrollBars(
        scrollContainer(SHOW_BOTH, [], overrides),
        ctx(),
        OWN_RECT
      );
      return [horizontal.rect, vertical.rect];
    };
    expect(bars(separated(10, 20))).toEqual(bars({}));
  });

  it('adds the separation of a reserved bar to the minimum size (scroll_container.cpp:61,69)', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 120, y: 90 } });
    const wide = scrollContainer(
      { horizontalScrollMode: 0, verticalScrollMode: 2 },
      [child],
      separated(10, 20)
    );
    const tall = scrollContainer(
      { horizontalScrollMode: 2, verticalScrollMode: 0 },
      [child],
      separated(10, 20)
    );
    expect(scrollContainerMinimumSize(wide, ctx())).toEqual({ x: 120 + THICKNESS + 10, y: 0 });
    expect(scrollContainerMinimumSize(tall, ctx())).toEqual({ x: 0, y: 90 + THICKNESS + 20 });
  });
});

/**
 * `draw_focus_border` reaches a still frame only through `_get_margins`
 * (`:103-130`). The focus panel needs focus (`scroll_container.cpp:474-475`:
 * `focus_border_is_drawn = draw_focus_border && (has_focus(true) || child_has_focus())`),
 * which no `.tscn` can author.
 */
describe('ScrollContainer.draw_focus_border (scroll_container.cpp::_get_margins)', () => {
  const RECT: Rect2 = { x: 0, y: 0, w: 300, h: 200 };

  // The margins feed `get_minimum_size` (`:74-75`), `_update_scrollbars` (`:583-585`),
  // `_update_scrollbar_position` (`:289-306`) and `_reposition_children` (`:344-348`).
  // `panel` is a `StyleBoxEmpty` (`default_theme.cpp:655-657`), and `focus`
  // (`:659`, `:60`, `default_margin = 4` at `:54`) gives 4 per side at scale 1.
  it('insets the content rect by the focus style margin on all four sides (scroll_container.cpp:344-348)', () => {
    const child = leaf('Scroll/Child', {
      customMinimumSize: { x: 50, y: 50 },
      sizeFlagsHorizontal: 3,
      sizeFlagsVertical: 3,
    });
    const n = scrollContainer({ drawFocusBorder: true }, [child]);
    const out = layoutRects(n, [{ node: child, minSize: { x: 50, y: 50 } }], RECT, ctx());
    // ofs = margins.position = (4, 4); size = 300-8 by 200-8.
    expect(out.get('Scroll/Child')).toEqual({ x: 4, y: 4, w: 292, h: 192 });
  });

  it('adds left+right and top+bottom to the minimum size unconditionally (scroll_container.cpp:74-75)', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 120, y: 60 } });
    const n = scrollContainer({ drawFocusBorder: true, horizontalScrollMode: 0, verticalScrollMode: 0 }, [
      child,
    ]);
    expect(scrollContainerMinimumSize(n, ctx())).toEqual({ x: 128, y: 68 });
  });

  it('insets both scrollbar rects by the same margins (scroll_container.cpp:296-306)', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 900, y: 900 } });
    const n = scrollContainer({ drawFocusBorder: true }, [child]);
    const out = scrollContainerScrollBars(n, ctx(), RECT);
    expect(out.horizontal.rect).toEqual({
      x: 4,
      y: 200 - 4 - THICKNESS,
      w: 300 - 8 - THICKNESS,
      h: THICKNESS,
    });
    expect(out.vertical.rect).toEqual({ x: 300 - 4 - THICKNESS, y: 4, w: THICKNESS, h: 200 - 8 - THICKNESS });
  });

  it('measures overflow against the margin-reduced size, so a child that only just fits now overflows (scroll_container.cpp:583-585)', () => {
    // 296 wide content against a 298-wide child: no bar without the flag, a bar with it.
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 298, y: 50 } });
    const without = scrollContainer({}, [child]);
    const with_ = scrollContainer({ drawFocusBorder: true }, [child]);
    expect(scrollContainerScrollBars(without, ctx(), RECT).horizontal.visible).toBe(false);
    expect(scrollContainerScrollBars(with_, ctx(), RECT).horizontal.visible).toBe(true);
  });

  it('leaves every margin at zero when the flag is absent (panel is StyleBoxEmpty, default_theme.cpp:655-657)', () => {
    const child = leaf('Scroll/Child', {
      customMinimumSize: { x: 50, y: 50 },
      sizeFlagsHorizontal: 3,
      sizeFlagsVertical: 3,
    });
    const n = scrollContainer({}, [child]);
    const out = layoutRects(n, [{ node: child, minSize: { x: 50, y: 50 } }], RECT, ctx());
    expect(out.get('Scroll/Child')).toEqual({ x: 0, y: 0, w: 300, h: 200 });
  });
});

/**
 * `_update_scroll_hints` (`scroll_container.cpp:606-658`): the two hints that
 * fade the edge the content continues past. Each branch is gated on the other
 * axis showing no hint (`:623,633,641,651`), so overflow on both axes draws none.
 */
describe('ScrollContainer.scroll_hint_mode (scroll_container.cpp::_update_scroll_hints)', () => {
  const RECT: Rect2 = { x: 0, y: 0, w: 300, h: 200 };

  // `v_scroll_below_max` holds on overflow of more than a pixel, and
  // `v_scroll_value > 1` when `scroll_vertical` is authored. `scene/theme/icons/`:
  // `scroll_hint_vertical.svg` is 32x24 and `scroll_hint_horizontal.svg` 24x32,
  // read only across the fade (`get_height()` at `:627,636`, `get_width()` at `:643,652`).
  function hints(props: Partial<ScrollContainerProperties>, minSize: { x: number; y: number }) {
    const child = leaf('Scroll/Child', { customMinimumSize: minSize });
    return scrollContainerScrollBars(scrollContainer(props, [child]), ctx(), RECT).hints;
  }

  it('shows the bottom-right vertical hint when the content overflows downward (scroll_container.cpp:633)', () => {
    // v_scroll_below_max: 0 < 500 - 200 - 1. h stays within 300, so
    // show_horizontal_hints is false and the vertical branch is not suppressed.
    const out = hints({ scrollHintMode: 1 }, { x: 100, y: 500 });
    expect(out.topLeft).toBeNull();
    // Godot's own anchors: SIDE_RIGHT at ANCHOR_END + size.x (`:625`), so the
    // rect is twice the container wide and the clip cuts the overhang.
    expect(out.bottomRight).toEqual({
      rect: { x: 0, y: 176, w: 600, h: 24 },
      vertical: true,
      flipH: false,
      flipV: true,
    });
  });

  it('shows the top-left vertical hint only once the authored offset passes 1 (scroll_container.cpp:623)', () => {
    const out = hints({ scrollHintMode: 1, scrollVertical: 100 }, { x: 100, y: 500 });
    expect(out.topLeft).toEqual({
      rect: { x: 0, y: 0, w: 600, h: 24 },
      vertical: true,
      flipH: false,
      flipV: false,
    });
  });

  it('shows the bottom-right horizontal hint when only the width overflows (scroll_container.cpp:651)', () => {
    const out = hints({ scrollHintMode: 1 }, { x: 900, y: 50 });
    expect(out.topLeft).toBeNull();
    expect(out.bottomRight).toEqual({
      rect: { x: 276, y: 0, w: 24, h: 200 },
      vertical: false,
      flipH: true,
      flipV: false,
    });
  });

  it('draws no hint at all when both axes overflow (scroll_container.cpp:623,641)', () => {
    const out = hints({ scrollHintMode: 1 }, { x: 900, y: 500 });
    expect(out.topLeft).toBeNull();
    expect(out.bottomRight).toBeNull();
  });

  it('SCROLL_HINT_MODE_TOP_AND_LEFT suppresses the bottom-right hint (scroll_container.cpp:633)', () => {
    const out = hints({ scrollHintMode: 2 }, { x: 100, y: 500 });
    expect(out.topLeft).toBeNull();
    expect(out.bottomRight).toBeNull();
  });

  it('SCROLL_HINT_MODE_BOTTOM_AND_RIGHT keeps it (scroll_container.cpp:633)', () => {
    expect(hints({ scrollHintMode: 3 }, { x: 100, y: 500 }).bottomRight).not.toBeNull();
  });

  it('draws nothing at the default SCROLL_HINT_MODE_DISABLED (scroll_container.h:91)', () => {
    const out = hints({}, { x: 100, y: 500 });
    expect(out.topLeft).toBeNull();
    expect(out.bottomRight).toBeNull();
  });

  it('measures the overflow against the margin-reduced size, as _update_scroll_hints does (scroll_container.cpp:607-609)', () => {
    // 200 - 8 = 192 of inner height against a 194-tall child: below max only
    // once draw_focus_border has taken its four margins.
    expect(hints({ scrollHintMode: 1 }, { x: 100, y: 194 }).bottomRight).toBeNull();
    expect(
      hints({ scrollHintMode: 1, drawFocusBorder: true }, { x: 100, y: 194 }).bottomRight
    ).not.toBeNull();
  });

  describe('with the icons of a theme', () => {
    /** Different on both axes, so a swapped axis shows. */
    const ICON_SIZES = {
      scroll_hint_vertical: { x: 30, y: 40 },
      scroll_hint_horizontal: { x: 17, y: 50 },
    };

    function themedHints(props: Partial<ScrollContainerProperties>, minSize: { x: number; y: number }) {
      const child = leaf('Scroll/Child', { customMinimumSize: minSize });
      const n = scrollContainer({ scrollHintMode: 1, ...props }, [child], { textureSlots: ICON_SIZES });
      return scrollContainerScrollBars(n, ctx(), RECT).hints;
    }

    it('takes the height of scroll_hint_vertical (scroll_container.cpp:627,636)', () => {
      const { topLeft, bottomRight } = themedHints({ scrollVertical: 100 }, { x: 100, y: 500 });
      expect(topLeft?.rect).toEqual({ x: 0, y: 0, w: 600, h: 40 });
      expect(bottomRight?.rect).toEqual({ x: 0, y: 160, w: 600, h: 40 });
    });

    it('takes the width of scroll_hint_horizontal (scroll_container.cpp:643,652)', () => {
      const { topLeft, bottomRight } = themedHints({ scrollHorizontal: 100 }, { x: 900, y: 50 });
      expect(topLeft?.rect).toEqual({ x: 0, y: 0, w: 17, h: 200 });
      expect(bottomRight?.rect).toEqual({ x: 283, y: 0, w: 17, h: 200 });
    });
  });

  it('scales the default icons with the theme (default_theme.cpp:82-84)', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 100, y: 500 } });
    const n = scrollContainer({ scrollHintMode: 1 }, [child]);
    const { bottomRight } = scrollContainerScrollBars(n, createSolveContext(nativeTheme(2)), RECT).hints;
    expect(bottomRight?.rect).toEqual({ x: 0, y: 152, w: 600, h: 48 });
  });

  it('swaps which end SCROLL_HINT_MODE_TOP_AND_LEFT names on the horizontal axis under RTL (scroll_container.cpp:641,651)', () => {
    const child = leaf('Scroll/Child', { customMinimumSize: { x: 900, y: 50 } });
    const n = { ...scrollContainer({ scrollHintMode: 2 }, [child]), rtl: true };
    // TOP_AND_LEFT reads as "bottom and right" on an RTL horizontal axis, so
    // the end the content continues past is hinted rather than the origin.
    expect(scrollContainerScrollBars(n, ctx(), RECT).hints.bottomRight).not.toBeNull();
  });
});

// scroll_container.cpp:876-877
describe('scrollContainerTextureSlots', () => {
  const { node } = scrollContainer({}, []);
  const vertical = sizedIcon([30, 40]);
  const horizontal = sizedIcon([17, 50]);

  it('asks for the size of both hint icons', () => {
    const themedIcons = { scroll_hint_horizontal: horizontal, scroll_hint_vertical: vertical };
    expect(scrollContainerTextureSlots(node, themedIcons).map(({ key }) => key)).toEqual([
      'scroll_hint_vertical',
      'scroll_hint_horizontal',
    ]);
  });

  it('asks for none where the theme sets neither, which leaves the default icons', () => {
    expect(scrollContainerTextureSlots(node)).toEqual([]);
    expect(scrollContainerTextureSlots(node, {})).toEqual([]);
  });

  it('asks for the one that the theme sets, and for no icon of another name', () => {
    const themedIcons = { scroll_hint_horizontal: horizontal, scroll_hint: vertical };
    expect(scrollContainerTextureSlots(node, themedIcons).map(({ key }) => key)).toEqual([
      'scroll_hint_horizontal',
    ]);
  });
});
