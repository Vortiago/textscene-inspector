/**
 * ItemList's pack versus Godot 4.6.3: the per-item minimum size (`scene/gui/item_list.cpp:1743-1796`)
 * and the row-packing loop of `force_update_list_size` (`:1798-1912`).
 */
import { defaultThemeAt } from '../../../../godot/scene/defaultTheme/defaultTheme';
import { defaultConstantsOf } from '../../../../r3f/controls/native/defaultThemeRecords';
import { describe, expect, it } from 'vitest';
import {
  itemIconPackedSize,
  itemListMaxColumnWidth,
  itemListSpacing,
  itemMinimumSize,
  packItemListRows,
  scaledSize,
} from './itemListPack';
import { ItemListIconMode } from '../../../../godot/scene/gui';
import type { Vector2 } from '../../../../godot/math/vector';

const { ICON_MODE_LEFT } = ItemListIconMode;

/** One text-only item, TOP mode, one line: its minsize y is text + line_separation + v_separation. */
function topTextItem(textHeight: number) {
  return {
    hasIcon: false,
    iconSize: { x: 0, y: 0 },
    hasText: true,
    textSize: { x: 10, y: textHeight },
    iconMode: ItemListIconMode.ICON_MODE_TOP,
    maxTextLines: 1,
    fixedColumnWidth: 0,
  };
}

/** The ItemList constants of the default theme at `scale`, as the tree build gives a node with no override. */
function itemListConstantsAt(scale: number) {
  return defaultConstantsOf(defaultThemeAt(scale)).ItemList!;
}

describe('itemListSpacing', () => {
  it('is round(4*scale) and round(2*scale) at scale 1 (default_theme.cpp:945-948)', () => {
    expect(itemListSpacing(itemListConstantsAt(1))).toEqual({
      hSeparation: 4,
      vSeparation: 4,
      iconMargin: 4,
      lineSeparation: 2,
    });
  });

  it('scales with the project theme scale', () => {
    expect(itemMinimumSize(topTextItem(20), itemListSpacing(itemListConstantsAt(2))).y).toBe(20 + 4 + 8);
  });

  it('takes each constant the node overrides', () => {
    const constants = { h_separation: 10, v_separation: 6, icon_margin: 3, line_separation: 1 };
    expect(itemListSpacing({ ...itemListConstantsAt(1), ...constants })).toEqual({
      hSeparation: 10,
      vSeparation: 6,
      iconMargin: 3,
      lineSeparation: 1,
    });
  });
});

describe('itemIconPackedSize', () => {
  it('scales the natural icon size by icon_scale (happy path)', () => {
    expect(itemIconPackedSize(true, { x: 16, y: 16 }, undefined, 2)).toEqual({ x: 32, y: 32 });
  });

  it('is zero for an item with no icon (error path)', () => {
    expect(itemIconPackedSize(false, { x: 16, y: 16 }, undefined, 1)).toEqual({ x: 0, y: 0 });
  });

  it('uses fixed_icon_size (scaled) over the natural size once both axes are set (edge case)', () => {
    expect(itemIconPackedSize(true, { x: 16, y: 16 }, { x: 24, y: 24 }, 1.5)).toEqual({ x: 36, y: 36 });
  });

  it('treats an unresolved (null) natural size as zero contribution, not a crash', () => {
    expect(itemIconPackedSize(true, null, undefined, 1)).toEqual({ x: 0, y: 0 });
  });
});

// item_list.cpp:1538-1542
describe('scaledSize', () => {
  it('scales both sides', () => {
    expect(scaledSize({ x: 16, y: 24 }, 1.5)).toEqual({ x: 24, y: 36 });
  });

  it('rounds the scale and each side to float', () => {
    const tenth = Math.fround(0.1);
    expect(scaledSize({ x: 16, y: 3 }, 0.1)).toEqual({
      x: Math.fround(16 * tenth),
      y: Math.fround(3 * tenth),
    });
  });

  it('keeps the sign of a side, and gives no size at a scale of 0', () => {
    expect(scaledSize({ x: -30, y: 20 }, 2)).toEqual({ x: -60, y: 40 });
    expect(scaledSize({ x: 30, y: 20 }, 0)).toEqual({ x: 0, y: 0 });
  });
});

describe('itemMinimumSize', () => {
  const spacing = itemListSpacing(itemListConstantsAt(1));

  it('LEFT icon mode: icon width + text width, max of the two heights (happy path)', () => {
    const min = itemMinimumSize(
      {
        hasIcon: true,
        iconSize: { x: 16, y: 16 },
        hasText: true,
        textSize: { x: 40, y: 20 },
        iconMode: ICON_MODE_LEFT,
        maxTextLines: 1,
        fixedColumnWidth: 0,
      },
      spacing
    );
    // x = 16(icon) + 4(icon_margin) + 40(text) = 60; y = max(16, 20) = 20; then h/v separation 4.
    expect(min).toEqual({ x: 60 + 4, y: 20 + 4 });
  });

  it('TOP icon mode: max of icon/text width, summed heights plus line_separation*max_text_lines (error path)', () => {
    const min = itemMinimumSize(
      {
        hasIcon: true,
        iconSize: { x: 16, y: 16 },
        hasText: true,
        textSize: { x: 40, y: 20 },
        iconMode: ItemListIconMode.ICON_MODE_TOP,
        maxTextLines: 2,
        fixedColumnWidth: 0,
      },
      spacing
    );
    // x = max(16, 40) = 40; y = 16(icon) + 4(icon_margin) + 20(text) + 2(line_separation)*2 = 44; then h/v separation 4.
    expect(min).toEqual({ x: 40 + 4, y: 44 + 4 });
  });

  it('fixed_column_width overrides the computed width outright (edge case)', () => {
    const min = itemMinimumSize(
      {
        hasIcon: false,
        iconSize: { x: 0, y: 0 },
        hasText: true,
        textSize: { x: 40, y: 20 },
        iconMode: ICON_MODE_LEFT,
        maxTextLines: 1,
        fixedColumnWidth: 96,
      },
      spacing
    );
    expect(min.x).toBe(96 + 4);
  });

  it('itemMinimumSize adds h/v separation on top of the content size', () => {
    const min = itemMinimumSize(
      {
        hasIcon: false,
        iconSize: { x: 0, y: 0 },
        hasText: true,
        textSize: { x: 10, y: 10 },
        iconMode: ICON_MODE_LEFT,
        maxTextLines: 1,
        fixedColumnWidth: 0,
      },
      spacing
    );
    expect(min).toEqual({ x: 14, y: 14 });
  });
});

/** The default theme's vertical scrollbar minimum width (`scrollBarMinimumSize(true, theme).x`). */
const VERTICAL_BAR_MIN_WIDTH = 8;

function packInput(overrides: Partial<Parameters<typeof packItemListRows>[0]>) {
  return {
    itemSizes: [],
    maxColumnWidth: 0,
    sameColumnWidth: false,
    maxColumns: 1,
    fitSize: Number.POSITIVE_INFINITY,
    verticalBarMinWidth: VERTICAL_BAR_MIN_WIDTH,
    rtl: false,
    wraparoundItems: true,
    autoWidth: false,
    hSeparation: 4,
    availableHeight: Number.POSITIVE_INFINITY,
    ...overrides,
  };
}

describe('packItemListRows', () => {
  const FOUR_ITEMS: Vector2[] = [
    { x: 20, y: 10 },
    { x: 20, y: 10 },
    { x: 20, y: 10 },
    { x: 20, y: 10 },
  ];

  it('packs 4 equal items into 2 columns, one separator between the two rows (happy path)', () => {
    const result = packItemListRows({
      itemSizes: FOUR_ITEMS,
      maxColumnWidth: 20,
      sameColumnWidth: false,
      maxColumns: 2,
      fitSize: Number.POSITIVE_INFINITY,
      verticalBarMinWidth: VERTICAL_BAR_MIN_WIDTH,
      rtl: false,
      wraparoundItems: true,
      autoWidth: false,
      hSeparation: 4,
      availableHeight: Number.POSITIVE_INFINITY,
    });
    expect(result.items.map((i) => i.rect)).toEqual([
      { x: 0, y: 0, w: 20, h: 10 },
      { x: 20, y: 0, w: 20, h: 10 },
      { x: 0, y: 10, w: 20, h: 10 },
      { x: 20, y: 10, w: 20, h: 10 },
    ]);
    expect(result.separators).toEqual([10]);
    expect(result.contentWidth).toBe(40);
    expect(result.contentHeight).toBe(20);
  });

  it('a narrow fit_size wraps to 1 column when max_columns is unbounded (error path)', () => {
    const result = packItemListRows({
      itemSizes: FOUR_ITEMS,
      maxColumnWidth: 20,
      sameColumnWidth: false,
      maxColumns: 0,
      fitSize: 25, // fits exactly one 20-wide item, not two
      verticalBarMinWidth: VERTICAL_BAR_MIN_WIDTH,
      rtl: false,
      wraparoundItems: true,
      autoWidth: false,
      hSeparation: 4,
      availableHeight: Number.POSITIVE_INFINITY,
    });
    expect(result.items.map((i) => i.rect.x)).toEqual([0, 0, 0, 0]);
    expect(result.contentWidth).toBe(20);
    expect(result.contentHeight).toBe(40);
  });

  it('auto_width disables the width-overflow wrap even with a narrow fit_size (edge case)', () => {
    const result = packItemListRows({
      itemSizes: FOUR_ITEMS,
      maxColumnWidth: 20,
      sameColumnWidth: false,
      maxColumns: 0,
      fitSize: 25,
      verticalBarMinWidth: VERTICAL_BAR_MIN_WIDTH,
      rtl: false,
      wraparoundItems: true,
      autoWidth: true,
      hSeparation: 4,
      availableHeight: Number.POSITIVE_INFINITY,
    });
    // All 4 items in one row, unbounded by fit_size.
    expect(result.items.map((i) => i.rect.x)).toEqual([0, 20, 40, 60]);
    expect(result.contentHeight).toBe(10);
  });

  it('same_column_width stretches every item to the widest one, plus h_separation', () => {
    const result = packItemListRows({
      itemSizes: [
        { x: 20, y: 10 },
        { x: 30, y: 10 },
      ],
      maxColumnWidth: 30,
      sameColumnWidth: true,
      maxColumns: 2,
      fitSize: Number.POSITIVE_INFINITY,
      verticalBarMinWidth: VERTICAL_BAR_MIN_WIDTH,
      rtl: false,
      wraparoundItems: true,
      autoWidth: false,
      hSeparation: 4,
      availableHeight: Number.POSITIVE_INFINITY,
    });
    expect(result.items[0]!.rect.w).toBe(34);
    expect(result.items[1]!.rect.w).toBe(34);
  });

  it('reports a visible vertical scrollbar once content height exceeds the available page', () => {
    const result = packItemListRows({
      itemSizes: FOUR_ITEMS,
      maxColumnWidth: 20,
      sameColumnWidth: false,
      maxColumns: 1,
      fitSize: Number.POSITIVE_INFINITY,
      verticalBarMinWidth: VERTICAL_BAR_MIN_WIDTH,
      rtl: false,
      wraparoundItems: true,
      autoWidth: false,
      hSeparation: 4,
      availableHeight: 10,
    });
    expect(result.vertical.visible).toBe(true);
  });

  // item_list.cpp:1854-1885 -- page = 80 less the panel's 8 px of vertical margin.
  const rows = (count: number): Vector2[] => Array.from({ length: count }, () => ({ x: 40, y: 23 }));

  it('shows the vertical bar for six 23 px rows in an 80 px list (happy path)', () => {
    const result = packItemListRows(packInput({ itemSizes: rows(6), availableHeight: 72 }));
    expect(result.vertical).toEqual({ visible: true, min: 0, max: 138, page: 72 });
  });

  it('hides the vertical bar for three rows in the same list (error path)', () => {
    const result = packItemListRows(packInput({ itemSizes: rows(3), availableHeight: 72 }));
    expect(result.vertical).toEqual({ visible: false, min: 0, max: 72, page: 72 });
  });

  it('shows the horizontal bar only without wraparound_items and with wider content (item_list.cpp:1856-1860)', () => {
    const wide = { itemSizes: rows(4), maxColumns: 0, fitSize: 100, availableHeight: 72 };
    const unwrapped = packItemListRows(packInput({ ...wide, wraparoundItems: false }));
    expect(unwrapped.horizontal).toEqual({ visible: true, min: 0, max: 160, page: 100 });
    const wrapped = packItemListRows(packInput({ ...wide, wraparoundItems: true }));
    expect(wrapped.horizontal.visible).toBe(false);
  });

  it('mirrors the horizontal range under RTL without wraparound_items (item_list.cpp:1891-1893)', () => {
    const result = packItemListRows(
      packInput({ itemSizes: rows(4), maxColumns: 0, fitSize: 100, wraparoundItems: false, rtl: true })
    );
    expect(result.horizontal).toEqual({ visible: true, min: -60, max: 100, page: 100 });
  });

  describe('int sizes (item_list.cpp:1798,1814-1815)', () => {
    /** The expected offsets are `get_item_rect(i, false)` of Godot, less the 4 px of the panel. */
    const iconRows = (count: number, side: number, iconScale: number): Vector2[] =>
      Array.from({ length: count }, () =>
        itemMinimumSize(
          {
            hasIcon: true,
            iconSize: itemIconPackedSize(true, { x: side, y: side }, undefined, iconScale),
            hasText: false,
            textSize: { x: 0, y: 0 },
            iconMode: ICON_MODE_LEFT,
            maxTextLines: 1,
            fixedColumnWidth: 0,
          },
          itemListSpacing(itemListConstantsAt(1))
        )
      );
    const tops = (sizes: readonly Vector2[], maxColumns = 1) =>
      packItemListRows(packInput({ itemSizes: sizes, maxColumns })).items.map(({ rect }) => rect.y);

    it('places each row at the whole pixels of the rows above', () => {
      expect(tops(iconRows(4, 16, 1.3))).toEqual([0, 24, 48, 72]);
    });

    it('gives the items of a full and of a partial row the whole pixels of its height', () => {
      const packed = packItemListRows(packInput({ itemSizes: iconRows(3, 16, 1.3), maxColumns: 2 }));
      expect(packed.items.map(({ rect }) => rect.h)).toEqual([24, 24, 24]);
      expect(packed.separators).toEqual([24]);
      expect(packed.contentHeight).toBe(48);
    });

    it('keeps the fraction of each column and drops it from the content width', () => {
      const packed = packItemListRows(packInput({ itemSizes: iconRows(6, 16, 1.3), maxColumns: 0 }));
      expect(packed.items[5]!.rect.x).toBe(124);
      expect(packed.items[1]!.rect.x).toBe(Math.fround(24.8));
      expect(packed.contentWidth).toBe(148);
    });

    it.each([
      [1.15, 119],
      [0.57, 61],
    ])('takes the 32-bit product of a 100 px icon at icon_scale %f', (iconScale, height) => {
      expect(tops(iconRows(2, 100, iconScale))).toEqual([0, height]);
    });

    it('wraps two 20.4 px items in a 40.9 px list, whose fit_size is 40', () => {
      const sizes = iconRows(2, 16, 1.025);
      const packed = packItemListRows(packInput({ itemSizes: sizes, maxColumns: 0, fitSize: 40.9 }));
      expect(packed.items.map(({ column }) => column)).toEqual([0, 0]);
    });

    it('takes the whole pixels of the bar width off fit_size (item_list.cpp:1738)', () => {
      const sizes = Array.from({ length: 3 }, () => ({ x: 40, y: 10 }));
      const packed = packItemListRows(
        packInput({ itemSizes: sizes, maxColumns: 0, fitSize: 88, verticalBarMinWidth: 8.5 })
      );
      expect(packed.items.map(({ column }) => column)).toEqual([0, 1, 0]);
    });
  });

  describe('a pass after an overflow (item_list.cpp:1820-1846)', () => {
    it('starts from the row heights the pass before it wrote', () => {
      const icons = [
        [20, 20],
        [20, 20],
        [20, 60],
        [20, 20],
        [60, 20],
        [20, 20],
        [20, 20],
      ];
      const sizes = icons.map(([x, y]) => ({ x: x! + 4, y: y! + 4 }));
      const packed = packItemListRows(packInput({ itemSizes: sizes, maxColumns: 3, fitSize: 110 }));
      expect(packed.items.map(({ rect }) => [rect.x, rect.y, rect.h])).toEqual([
        [0, 0, 64],
        [24, 0, 64],
        [0, 64, 64],
        [24, 64, 64],
        [0, 128, 24],
        [64, 128, 24],
        [0, 152, 24],
      ]);
    });

    it('starts from the column widths same_column_width wrote', () => {
      const sizes = [10, 10, 60, 10, 10].map((width) => ({ x: width + 4, y: 24 }));
      const packed = packItemListRows(
        packInput({
          itemSizes: sizes,
          maxColumnWidth: 60,
          sameColumnWidth: true,
          maxColumns: 0,
          fitSize: 110,
        })
      );
      expect(packed.items.map(({ rect }) => rect.y)).toEqual([0, 24, 48, 72, 96]);
    });
  });

  describe('fit_size trim (item_list.cpp:1862-1863)', () => {
    // Five 40 px items at max_columns 0. The first attempt overflows at 85 px and settles on two
    // columns; the second attempt then runs at 85 - 8 = 77 px, where two columns no longer fit.
    const sizes: Vector2[] = Array.from({ length: 5 }, () => ({ x: 40, y: 10 }));
    const columnsOf = (overrides: Partial<Parameters<typeof packItemListRows>[0]>) =>
      packItemListRows(packInput({ itemSizes: sizes, maxColumns: 0, fitSize: 85, ...overrides })).items.map(
        (i) => i.column
      );

    it('takes the bar width off when the page holds the content', () => {
      expect(columnsOf({ availableHeight: 100 })).toEqual([0, 0, 0, 0, 0]);
    });

    it('takes the bar width off under RTL even when the content overflows', () => {
      expect(columnsOf({ availableHeight: 5, rtl: true })).toEqual([0, 0, 0, 0, 0]);
    });

    it('keeps fit_size when LTR content overflows the page', () => {
      expect(columnsOf({ availableHeight: 5 })).toEqual([0, 1, 0, 1, 0]);
    });
  });
});

describe('itemListMaxColumnWidth', () => {
  it('is the widest item width less the separation each width already carries', () => {
    expect(
      itemListMaxColumnWidth(
        [
          { x: 34, y: 10 },
          { x: 20, y: 10 },
        ],
        4
      )
    ).toBe(30);
  });
  it('subtracts nothing for a negative separation, which adds nothing', () => {
    expect(itemListMaxColumnWidth([{ x: 34, y: 10 }], -4)).toBe(34);
  });
  it('is zero without items', () => {
    expect(itemListMaxColumnWidth([], 4)).toBe(0);
  });
});
