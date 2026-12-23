import { describe, expect, it } from 'vitest';
import { isTabUnselectable, resolveTabBarCurrentTab } from './currentTab';
import { defaultThemeAt } from '../../../../godot/scene/defaultTheme/defaultTheme';
import { defaultStyleBoxesOf } from '../../../../r3f/controls/native/defaultThemeRecords';
import {
  computeTabBarDrawLayout,
  ensureNoOverOffset,
  measureTabSize,
  measureTabSizes,
  placeTabs,
  type TabBarLayoutInput,
  type TabLayoutInput,
  isCloseButtonVisible,
  layoutScrollArrows,
  layoutTabContent,
  pickTabStyleBox,
  resolveTabDrawState,
  tabBarThemeIconSize,
  tabBarFontColor,
  tabBarFontSizePx,
  tabBarIconColor,
  tabContentWidth,
  tabDrawX,
  tabWidthStyleMinWidth,
  shapeTabLabel,
} from './nativeSolver';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { controlSolverRegistry, type SolveContext } from '../../../../r3f/controls/native/solverRegistry';
import './solverRegistration';
import { tabBarModel } from './tabBarModel';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { controlNode, solveNode, withThemeItems } from '../../../../r3f/controls/native/testing/solveNode';
import type { TabBarProperties } from './types';
import { controlProps } from '../control/testing/controlProps';
import { visualChars } from '../../../../r3f/controls/native/text/textLayout.testkit';

/** `TabBar::get_minimum_size`, as the solver reads it. */
const tabBarMinimumSize = controlSolverRegistry.minimumSize('TabBar')!;

describe('resolveTabDrawState', () => {
  it('picks selected for the current tab', () => {
    expect(resolveTabDrawState({ disabled: false }, 1, 1)).toBe('selected');
  });
  it('picks disabled regardless of current (tab_bar.cpp:62 checks disabled FIRST)', () => {
    expect(resolveTabDrawState({ disabled: true }, 1, 1)).toBe('disabled');
  });
  it('picks unselected for every other tab', () => {
    expect(resolveTabDrawState({ disabled: false }, 0, 1)).toBe('unselected');
  });
});

describe('resolveTabBarCurrentTab', () => {
  const live = { disabled: false };
  const off = { disabled: true };
  /** The resolver over a tab list, as the TabBar calls it. */
  function resolve(
    authored: number | undefined,
    deselectEnabled: boolean,
    tabs: readonly { disabled: boolean; hidden?: boolean }[]
  ): number {
    return resolveTabBarCurrentTab(authored, deselectEnabled, tabs.length, (i) =>
      isTabUnselectable(tabs[i]!)
    );
  }

  it('is -1 for a bar with no tabs', () => {
    expect(resolve(undefined, false, [])).toBe(-1);
    expect(resolve(2, false, [])).toBe(-1);
  });

  it('opens on the first tab when no current_tab is authored (set_tab_count fixes -1 up to 0)', () => {
    expect(resolve(undefined, false, [live, live])).toBe(0);
  });

  it('keeps an authored index inside the tab range', () => {
    expect(resolve(1, false, [live, live, live])).toBe(1);
    expect(resolve(0, true, [live, live])).toBe(0);
  });

  it('drops an index past the last tab, which set_current_tab refuses, and opens on the default', () => {
    expect(resolve(3, false, [live, live, live])).toBe(0);
    expect(resolve(3, true, [live, live, live])).toBe(-1);
  });

  it('keeps -1 only where the bar can deselect: deselect_enabled, or every tab disabled or hidden', () => {
    expect(resolve(-1, false, [live, live])).toBe(0);
    expect(resolve(-1, true, [live, live])).toBe(-1);
    expect(resolve(undefined, true, [live, live])).toBe(-1);
    expect(resolve(-1, false, [off, { disabled: false, hidden: true }])).toBe(-1);
    expect(resolve(-1, false, [off, live])).toBe(0);
  });

  it('asks about a tab only until one is selectable', () => {
    const asked: number[] = [];
    resolveTabBarCurrentTab(undefined, false, 4, (i) => {
      asked.push(i);
      return i === 0;
    });
    expect(asked).toEqual([0, 1]);
  });
});

/** TabBar's boxes in the default theme table at scale 1 (`default_theme.cpp:974-985`). */
const TABLE_BOXES = defaultStyleBoxesOf(defaultThemeAt(1)).TabBar!;

describe('pickTabStyleBox / tabWidthStyleMinWidth', () => {
  it('picks the tab_<state> box', () => {
    expect(pickTabStyleBox(TABLE_BOXES, 'selected')).toBe(TABLE_BOXES.tab_selected);
  });

  it('unselected width measurement takes the WIDER of unselected/hovered (tab_bar.cpp:1764)', () => {
    const widerHovered = {
      ...TABLE_BOXES.tab_hovered!,
      contentMargin: { left: 50, top: 4, right: 50, bottom: 4 },
    };
    expect(tabWidthStyleMinWidth({ ...TABLE_BOXES, tab_hovered: widerHovered }, 'unselected')).toBe(100);
  });

  it('selected/disabled width never consults tab_hovered', () => {
    const widerHovered = {
      ...TABLE_BOXES.tab_hovered!,
      contentMargin: { left: 999, top: 4, right: 999, bottom: 4 },
    };
    expect(tabWidthStyleMinWidth({ ...TABLE_BOXES, tab_hovered: widerHovered }, 'selected')).toBe(20);
  });
});

describe('tabContentWidth', () => {
  it('sums style + icon + text + close, each gated by presence, one h_separation apart', () => {
    const width = tabContentWidth({
      styleMinWidth: 20,
      iconWidth: null,
      hSeparation: 4,
      textWidthPx: 30,
      hasText: true,
      closeVisible: false,
      closeIconWidth: 16,
      closeButtonMarginLeft: 4,
    });
    // 20 (style) + 30 (text) + 4 (separation) = 54, then the trailing
    // separation is removed since something beyond the style min was added.
    expect(width).toBe(50);
  });

  it('returns the bare style minimum when the tab has no icon/text/close', () => {
    const width = tabContentWidth({
      styleMinWidth: 20,
      iconWidth: null,
      hSeparation: 4,
      textWidthPx: 0,
      hasText: false,
      closeVisible: false,
      closeIconWidth: 16,
      closeButtonMarginLeft: 4,
    });
    expect(width).toBe(20);
  });

  it('adds icon + close alongside text, each with its own separation', () => {
    const width = tabContentWidth({
      styleMinWidth: 20,
      iconWidth: 12,
      hSeparation: 4,
      textWidthPx: 30,
      hasText: true,
      closeVisible: true,
      closeIconWidth: 16,
      closeButtonMarginLeft: 4,
    });
    // 20 + (12+4) + (30+4) + (4+16+4) - 4(trailing) = 20+16+34+24-4 = 90.
    expect(width).toBe(90);
  });
});

describe('isCloseButtonVisible', () => {
  it('SHOW_NEVER (0) is never visible', () => expect(isCloseButtonVisible(0, 0, 0)).toBe(false));
  it('SHOW_ACTIVE_ONLY (1) is visible only on the current tab', () => {
    expect(isCloseButtonVisible(1, 2, 2)).toBe(true);
    expect(isCloseButtonVisible(1, 1, 2)).toBe(false);
  });
  it('SHOW_ALWAYS (2) is visible on every tab', () => expect(isCloseButtonVisible(2, 5, -1)).toBe(true));
});

describe('computeTabBarDrawLayout', () => {
  const tab = (naturalWidth: number, overrides: Partial<TabLayoutInput> = {}): TabLayoutInput => ({
    disabled: false,
    hidden: false,
    naturalWidth,
    naturalTextWidth: 10,
    ...overrides,
  });
  /** A 200 px bar, left aligned and unclipped, 2 px between tabs and 16 px scroll icons. */
  const layout = (tabs: TabLayoutInput[], input: Partial<TabBarLayoutInput> = {}) =>
    computeTabBarDrawLayout(tabs, {
      barWidthPx: 200,
      alignment: 0,
      clipTabs: false,
      maxTabWidthPx: 0,
      tabSeparation: 2,
      incrementIconWidth: 16,
      decrementIconWidth: 16,
      currentTab: 0,
      scrollToSelected: true,
      ...input,
    });

  it('lays out every tab left-to-right, one tab_separation apart, when nothing overflows', () => {
    const out = layout([tab(30), tab(40), tab(50)]);
    expect(out.items.map((i) => [i.ofs, i.width])).toEqual([
      [0, 30],
      [32, 40],
      [74, 50],
    ]);
    expect(out.maxDrawnTab).toBe(2);
    expect(out.missingRight).toBe(false);
    expect(out.buttonsVisible).toBe(false);
  });

  it('clips trailing tabs that overflow the bar, exposing the scroll arrows', () => {
    const out = layout([tab(30), tab(40), tab(50)], { barWidthPx: 60, clipTabs: true });
    expect(out.maxDrawnTab).toBe(0);
    expect(out.items).toHaveLength(1);
    expect(out.missingRight).toBe(true);
    expect(out.buttonsVisible).toBe(true);
  });

  it('truncates a tab past max_tab_width: sizeTextless floors the text budget at 1px (tab_bar.cpp:1215-1222)', () => {
    const out = layout([tab(30, { naturalTextWidth: 15 })], { maxTabWidthPx: 20, tabSeparation: 0 });
    expect(out.items[0]).toMatchObject({ width: 20, textBudgetPx: 5, truncated: true });
  });

  it('omits a hidden tab from the drawn items and its own space entirely', () => {
    const out = layout([tab(30, { hidden: true }), tab(40)]);
    expect(out.items).toHaveLength(1);
    expect(out.items[0]).toMatchObject({ index: 1, ofs: 0 });
  });

  it('right-aligns a tab against the bar edge', () => {
    const out = layout([tab(30)], { barWidthPx: 100, alignment: 2, tabSeparation: 0 });
    expect(out.items[0]!.ofs).toBe(70);
  });

  it('returns an empty layout for zero tabs', () => {
    expect(layout([], { barWidthPx: 100, tabSeparation: 0 })).toEqual({
      items: [],
      offset: 0,
      maxDrawnTab: 0,
      missingRight: false,
      buttonsVisible: false,
    });
  });

  it('reserves incrementIconWidth + decrementIconWidth separately when they differ (a themed pair need not stay symmetric)', () => {
    const tabs = [tab(40), tab(40), tab(40)];
    const clipped = { barWidthPx: 100, clipTabs: true, tabSeparation: 0 };
    const small = layout(tabs, { ...clipped, incrementIconWidth: 5, decrementIconWidth: 5 });
    expect(small.maxDrawnTab).toBe(1);
    // A large reserved gap (limitMinusButtons=100-30-30=40) does not fit under 80:
    // the while-loop sheds tab 1 too, dropping maxDrawnTab to 0.
    const large = layout(tabs, { ...clipped, incrementIconWidth: 30, decrementIconWidth: 30 });
    expect(large.maxDrawnTab).toBe(0);
    // The two widths need not match, which a themed pair needs.
    const asymmetric = layout(tabs, { ...clipped, incrementIconWidth: 55, decrementIconWidth: 5 });
    expect(asymmetric.maxDrawnTab).toBe(0);
  });

  describe('scrolling to the current tab (ensure_tab_visible, tab_bar.cpp:1875-1920)', () => {
    /** Four 40 px tabs in a 130 px bar: with 16 px arrows tabs 0 and 1 fit at offset 0. */
    const tabs = [tab(40), tab(40), tab(40), tab(40)];
    const clipped = { barWidthPx: 130, clipTabs: true, tabSeparation: 0 };

    it('leaves the strip at tab 0 when the current tab is already drawn', () => {
      const out = layout(tabs, { ...clipped, currentTab: 1 });
      expect(out.offset).toBe(0);
      expect(out.items.map((i) => i.index)).toEqual([0, 1]);
    });

    it('starts the strip one tab on when the current tab is the first one past the last drawn', () => {
      const out = layout(tabs, { ...clipped, currentTab: 2 });
      expect(out.offset).toBe(1);
      expect(out.items.map((i) => [i.index, i.ofs])).toEqual([
        [1, 0],
        [2, 40],
      ]);
      expect(out).toMatchObject({ maxDrawnTab: 2, missingRight: true, buttonsVisible: true });
    });

    it('scrolls the last tab in beside the arrows, with nothing missing on the right', () => {
      const out = layout(tabs, { ...clipped, currentTab: 3 });
      expect(out).toMatchObject({ offset: 2, maxDrawnTab: 3, missingRight: false, buttonsVisible: true });
      expect(out.items.map((i) => i.index)).toEqual([2, 3]);
    });

    it.each([
      ['scroll_to_selected is off', { currentTab: 3, scrollToSelected: false }],
      ['no tab is current', { currentTab: -1 }],
    ])('keeps the strip at tab 0 when %s', (_name, input) => {
      expect(layout(tabs, { ...clipped, ...input }).offset).toBe(0);
    });

    it('keeps the strip at tab 0 when the current tab is hidden', () => {
      const hiddenCurrent = tabs.map((t, i) => (i === 3 ? { ...t, hidden: true } : t));
      expect(layout(hiddenCurrent, { ...clipped, currentTab: 3 }).offset).toBe(0);
    });

    it('keeps the strip at tab 0 for a current tab past the last tab', () => {
      expect(layout(tabs, { ...clipped, currentTab: tabs.length }).offset).toBe(0);
    });

    it('centres the scrolled strip in the space beside the arrows', () => {
      const out = layout(tabs, { ...clipped, currentTab: 3, alignment: 1 });
      // tab_bar.cpp:1273: (limit_minus_buttons - w) / 2 = (130 - 32 - 80) / 2.
      expect(out.items[0]!.ofs).toBe(9);
    });
  });
});

describe('ensureNoOverOffset (TabBar::_ensure_no_over_offset, tab_bar.cpp:1827-1860)', () => {
  /** Three or four 40 px tabs in a 130 px bar: with 16 px arrows, 98 px sit beside them. */
  const pullBack = (tabCount: number, offset: number) => {
    const tabs: TabLayoutInput[] = Array.from({ length: tabCount }, () => ({
      disabled: false,
      hidden: false,
      naturalWidth: 40,
      naturalTextWidth: 10,
    }));
    const input: TabBarLayoutInput = {
      barWidthPx: 130,
      alignment: 0,
      clipTabs: true,
      maxTabWidthPx: 0,
      tabSeparation: 0,
      incrementIconWidth: 16,
      decrementIconWidth: 16,
      currentTab: 0,
      scrollToSelected: true,
    };
    const sizes = measureTabSizes(tabs, 0);
    return ensureNoOverOffset(tabs, sizes, placeTabs(tabs, sizes, input, offset), offset, input);
  };

  it('pulls the strip back while the tabs before it still fit beside the arrows', () => {
    expect(pullBack(4, 3)).toBe(2);
  });

  it('pulls the strip back to tab 0 once every earlier tab fits without the arrows', () => {
    expect(pullBack(3, 2)).toBe(0);
  });

  it('leaves a strip at tab 0 alone', () => {
    expect(pullBack(4, 0)).toBe(0);
  });
});

describe('tabBarThemeIconSize (BIND_THEME_ITEM_CUSTOM(..., close_icon, "close") et al., tab_bar.cpp:2160-2182)', () => {
  it('is the vendored 16x16 default when nothing themed it', () => {
    expect(tabBarThemeIconSize({ textureSlots: {} }, 'close', 1)).toEqual({ x: 16, y: 16 });
  });

  it('is the vendored default at the theme scale: 24x24 at 1.5, never below a pixel', () => {
    expect(tabBarThemeIconSize({ textureSlots: {} }, 'close', 1.5)).toEqual({ x: 24, y: 24 });
    expect(tabBarThemeIconSize({ textureSlots: {} }, 'increment', 0.01)).toEqual({ x: 1, y: 1 });
  });

  it('is the themed size when the walker resolved a "close"/"increment"/"decrement" slot', () => {
    expect(tabBarThemeIconSize({ textureSlots: { close: { x: 24, y: 24 } } }, 'close', 1)).toEqual({
      x: 24,
      y: 24,
    });
    expect(tabBarThemeIconSize({ textureSlots: {} }, 'increment', 1)).toEqual({ x: 16, y: 16 });
  });
});

// tab_bar.cpp:1215-1223
describe('measureTabSize', () => {
  const tab = { naturalWidth: 100, naturalTextWidth: 70 };

  it('trims the title to the room that max_tab_width leaves beside it', () => {
    expect(measureTabSize(tab, 80)).toEqual({ width: 80, textBudgetPx: 50, truncated: true });
  });

  it('keeps 1 px of title when the rest of the tab fills max_tab_width', () => {
    expect(measureTabSize(tab, 20)).toEqual({ width: 31, textBudgetPx: 1, truncated: true });
  });

  it.each([0, 100])('keeps the natural width at a max_tab_width of %i', (maxTabWidthPx) => {
    expect(measureTabSize(tab, maxTabWidthPx)).toEqual({ width: 100, textBudgetPx: 70, truncated: false });
  });
});

describe('tabBarMinimumSize — a themed "close" icon widens both axes (tab_bar.cpp:44-122)', () => {
  function ctx(): SolveContext {
    return { theme: nativeTheme(1), measureText: null, combinedMinimumSize: () => ({ x: 0, y: 0 }) };
  }

  function node(overrides: Partial<SolveNode> = {}): SolveNode {
    const props: TabBarProperties = controlProps({
      name: 'T',
      tabs: [{ title: '', tooltip: '', disabled: false }],
      tabCloseDisplayPolicy: 2, // ALWAYS
    });
    return withThemeItems({
      ...solveNode(),
      path: 'T',
      node: controlNode('T', 'TabBar', props),
      ...overrides,
    });
  }

  it('floors on the vendored 16x16 close icon when untethered', () => {
    const size = tabBarMinimumSize(node(), ctx());
    // styleMinWidth(0, no styleboxes resolved) + closeButtonMarginLeft(0, no button style resolved) + close(16).
    expect(size.x).toBeGreaterThanOrEqual(16);
    expect(size.y).toBeGreaterThanOrEqual(16);
  });

  it('floors on the scaled close icon: the same minimum as a themed 24x24 close at scale 1.5', () => {
    const at15: SolveContext = { ...ctx(), theme: nativeTheme(1.5) };
    const themed = node({ textureSlots: { close: { x: 24, y: 24 } } });

    expect(tabBarMinimumSize(node(), at15)).toEqual(tabBarMinimumSize(themed, at15));
  });

  it("pads the close button by the button_highlight box's left margin (tab_bar.cpp:89-100)", () => {
    const highlight = {
      ...TABLE_BOXES.button_highlight!,
      contentMargin: { left: 20, top: 0, right: 0, bottom: 0 },
    };
    const padded = node({ styleBoxes: { button_highlight: highlight } });
    const tableLeft = TABLE_BOXES.button_highlight!.contentMargin.left;
    expect(tabBarMinimumSize(withThemeItems(padded), ctx()).x - tabBarMinimumSize(node(), ctx()).x).toBe(
      20 - tableLeft
    );
  });

  it('widens on a themed "close" icon bigger than the vendored default', () => {
    const untetheredSize = tabBarMinimumSize(node(), ctx());
    const themedSize = tabBarMinimumSize(node({ textureSlots: { close: { x: 40, y: 32 } } }), ctx());
    expect(themedSize.x).toBeGreaterThan(untetheredSize.x);
    expect(themedSize.y).toBeGreaterThan(untetheredSize.y);
  });
});

describe('tabBarFontSizePx', () => {
  // `theme_cache.font_size` (`tab_bar.cpp:365`) is a bound theme item (`tab_bar.cpp:2179`),
  // so a node-local override wins, but only while it is positive (`control.cpp:3113-3117`).
  const THEME = nativeTheme(1);
  const bar = (): SolveNode =>
    withThemeItems({
      ...solveNode(),
      path: 'T',
      node: controlNode('T', 'TabBar', { name: 'T' }),
    });

  it('answers the theme default when the node overrides nothing', () => {
    expect(tabBarFontSizePx(bar(), {})).toBe(THEME.fontSize);
  });

  it('a positive theme_override_font_sizes/font_size wins', () => {
    expect(tabBarFontSizePx(bar(), { themeOverrideFontSizes: { font_size: 28 } })).toBe(28);
  });

  it('an override of 0 falls through (control.cpp:3115 requires > 0)', () => {
    expect(tabBarFontSizePx(bar(), { themeOverrideFontSizes: { font_size: 0 } })).toBe(THEME.fontSize);
  });

  it('ignores a DIFFERENT size key', () => {
    expect(tabBarFontSizePx(bar(), { themeOverrideFontSizes: { normal_font_size: 28 } })).toBe(
      THEME.fontSize
    );
  });
});

describe('tabBarMinimumSize — the tab buffer is shaped at theme_cache.font_size', () => {
  // `TabBar::_shape` shapes every tab at the font size above. `ms.height` floors on that
  // buffer (tab_bar.cpp:82) and `ms.width` on its advance (tab_bar.cpp:80).
  function ctx(): SolveContext {
    return {
      theme: nativeTheme(1),
      measureText: () => ({ x: 0, y: 0 }),
      combinedMinimumSize: () => ({ x: 0, y: 0 }),
    };
  }

  function node(props: Partial<TabBarProperties> = {}): SolveNode {
    const properties: TabBarProperties = controlProps({
      name: 'T',
      tabs: [{ title: 'Map', tooltip: '', disabled: false }],
      ...props,
    });
    return withThemeItems({
      ...solveNode(),
      path: 'T',
      node: controlNode('T', 'TabBar', properties),
    });
  }

  function sizeOf(n: SolveNode) {
    return tabBarMinimumSize(n, ctx());
  }

  it('an override above the theme default raises and widens the bar', () => {
    const overridden = sizeOf(node({ themeOverrideFontSizes: { font_size: 32 } }));
    const plain = sizeOf(node());
    expect(overridden.y).toBeGreaterThan(plain.y);
    expect(overridden.x).toBeGreaterThan(plain.x);
  });

  it('an override below the theme default lowers and narrows it', () => {
    const overridden = sizeOf(node({ themeOverrideFontSizes: { font_size: 8 } }));
    const plain = sizeOf(node());
    expect(overridden.y).toBeLessThan(plain.y);
    expect(overridden.x).toBeLessThan(plain.x);
  });

  it('an override of 0 falls through to the theme default (control.cpp:3115)', () => {
    expect(sizeOf(node({ themeOverrideFontSizes: { font_size: 0 } }))).toEqual(sizeOf(node()));
  });

  it('counts a truncated title at its trimmed width (tab_bar.cpp:80, tab_bar.cpp:1220)', () => {
    const tabs = [{ title: 'Inventory', tooltip: '', disabled: false }];
    expect(sizeOf(node({ tabs })).x).toBeGreaterThan(60);
    expect(sizeOf(node({ tabs, maxTabWidth: 60 })).x).toBe(60);
  });

  // `_draw_tab` centres the buffer as `get_margin(SIDE_TOP) + ((sb_rect.size.y - sb_ms.y) -
  // text_buf->get_size().y) / 2` (tab_bar.cpp:677) in the rect floored at `text_buf->get_size().y
  // + y_margin` (tab_bar.cpp:82). One buffer feeds both, so the term cannot go negative.
  it('the bar the solver sizes contains the buffer the painter shapes, at any font size', () => {
    const style = pickTabStyleBox(TABLE_BOXES, 'unselected');
    for (const fontSize of [8, 16, 28, 32]) {
      const n = node({ themeOverrideFontSizes: { font_size: fontSize } });
      const props = n.node.properties as TabBarProperties;
      const layout = shapeTabLabel('Map', n, { fontSizePx: tabBarFontSizePx(n, props) });
      const content = layoutTabContent({
        barHeightPx: sizeOf(n).y,
        style,
        tabWidthPx: 400,
        iconSize: null,
        hasText: true,
        textNaturalHeightPx: layout.heightPx,
        textAdvanceWidthPx: layout.widthPx,
        hSeparation: 4,
        closeVisible: false,
        closeIconSize: { x: 16, y: 16 },
        buttonHlMargin: { left: 0, top: 0, right: 0, bottom: 0 },
        rtl: false,
      });
      expect(content.text?.offset.y).toBe(style.contentMargin.top);
    }
  });
});

describe('tabDrawX', () => {
  it('draws a tab at its own ofs_cache under LTR (tab_bar.cpp:552,1931)', () => {
    expect(tabDrawX(40, 100, 300, false)).toBe(40);
  });

  it('mirrors the tab inside the bar under RTL: size.width - ofs_cache - size_cache (tab_bar.cpp:552,1929)', () => {
    expect(tabDrawX(40, 100, 300, true)).toBe(160);
  });

  it('puts the FIRST tab against the right edge under RTL', () => {
    expect(tabDrawX(0, 120, 300, true)).toBe(180);
  });
});

describe('layoutTabContent truncates each drawn position (tab_bar.cpp:662,668,676,734)', () => {
  // An odd leftover height centres every element on a half pixel.
  const out = layoutTabContent({
    barHeightPx: 31,
    style: { ...TABLE_BOXES.tab_selected!, contentMargin: { left: 10.5, top: 4, right: 10, bottom: 4 } },
    tabWidthPx: 120,
    iconSize: { x: 16, y: 16 },
    hasText: true,
    textNaturalHeightPx: 18,
    textAdvanceWidthPx: 40,
    hSeparation: 4,
    closeVisible: true,
    closeIconSize: { x: 16, y: 16 },
    buttonHlMargin: { left: 3, top: 2, right: 3, bottom: 2 },
    rtl: false,
  });

  it('draws the icon at a whole pixel', () => {
    expect(out.icon?.rect).toMatchObject({ x: 10, y: 7 });
  });

  it('draws the title at a whole pixel', () => {
    expect(out.text?.offset).toEqual({ x: 30, y: 6 });
  });

  it('draws the close icon at a whole pixel', () => {
    expect(out.close?.iconOffset).toEqual({ x: 77, y: 7 });
  });
});

describe('layoutTabContent under RTL', () => {
  const style = {
    ...TABLE_BOXES.tab_selected!,
    contentMargin: { left: 20, top: 4, right: 6, bottom: 4 },
  };
  const base = {
    barHeightPx: 40,
    style,
    tabWidthPx: 200,
    iconSize: { x: 16, y: 16 },
    hasText: true,
    textNaturalHeightPx: 18,
    textAdvanceWidthPx: 50,
    hSeparation: 4,
    closeVisible: true,
    closeIconSize: { x: 12, y: 12 },
    buttonHlMargin: { left: 3, top: 2, right: 3, bottom: 2 },
  };

  it('flows icon, text and close right to left from the tab width minus the style LEFT margin (tab_bar.cpp:660,668,676,721)', () => {
    const out = layoutTabContent({ ...base, rtl: true });
    // p_x = size_cache - margin(SIDE_LEFT) = 200 - 20 = 180: Godot measures the
    // left margin from the right edge here, never the right margin.
    expect(out.icon?.rect.x).toBe(180 - 16);
    // p_x = 180 - 16 - 4 = 160; text at p_x - size_text.
    expect(out.text?.offset.x).toBe(160 - 50);
    // p_x = 160 - 50 - 4 = 106; close rect at p_x - cb width (3 + 12 + 3 = 18).
    expect(out.close?.rect.x).toBe(106 - 18);
    expect(out.close?.iconOffset.x).toBe(106 - 18 + 3);
  });

  it('leaves the LTR flow untouched', () => {
    const out = layoutTabContent({ ...base, rtl: false });
    expect(out.icon?.rect.x).toBe(20);
    expect(out.text?.offset.x).toBe(40);
    expect(out.close?.rect.x).toBe(94);
  });

  it('centres every element vertically the same way in both directions (tab_bar.cpp:668,677,722)', () => {
    const ltr = layoutTabContent({ ...base, rtl: false });
    const rtl = layoutTabContent({ ...base, rtl: true });
    expect(rtl.icon?.rect.y).toBe(ltr.icon?.rect.y);
    expect(rtl.text?.offset.y).toBe(ltr.text?.offset.y);
    expect(rtl.close?.rect.y).toBe(ltr.close?.rect.y);
  });
});

describe('layoutScrollArrows', () => {
  const base = {
    barWidthPx: 300,
    barHeightPx: 33,
    incrementIconSize: { x: 16, y: 16 },
    decrementIconSize: { x: 10, y: 10 },
    missingRight: true,
    canScrollBack: false,
  };

  it('puts both arrows against the RIGHT edge under LTR, decrement first (tab_bar.cpp:581,587)', () => {
    const out = layoutScrollArrows({ ...base, rtl: false });
    expect(out.decrement.x).toBe(300 - 16 - 10);
    expect(out.increment.x).toBe(300 - 16 - 10 + 10);
  });

  it('puts both arrows against the LEFT edge under RTL, decrement first, increment offset by the INCREMENT width (tab_bar.cpp:569,575)', () => {
    const out = layoutScrollArrows({ ...base, rtl: true });
    expect(out.decrement.x).toBe(0);
    expect(out.increment.x).toBe(16);
  });

  it('swaps which arrow missing_right lights up (tab_bar.cpp:569,575 vs :581,587)', () => {
    const ltr = layoutScrollArrows({ ...base, rtl: false });
    expect(ltr.decrement.dim).toBe(true);
    expect(ltr.increment.dim).toBe(false);
    const rtl = layoutScrollArrows({ ...base, rtl: true });
    expect(rtl.decrement.dim).toBe(false);
    expect(rtl.increment.dim).toBe(true);
  });

  it('lights the arrow toward the start once the strip has scrolled past tab 0 (tab_bar.cpp:573-585)', () => {
    const scrolled = { ...base, missingRight: false, canScrollBack: true };
    const ltr = layoutScrollArrows({ ...scrolled, rtl: false });
    expect(ltr.decrement.dim).toBe(false);
    expect(ltr.increment.dim).toBe(true);
    const rtl = layoutScrollArrows({ ...scrolled, rtl: true });
    expect(rtl.decrement.dim).toBe(true);
    expect(rtl.increment.dim).toBe(false);
  });

  it('dims both arrows once nothing is clipped off the end', () => {
    for (const rtl of [false, true]) {
      const out = layoutScrollArrows({ ...base, missingRight: false, rtl });
      expect(out.decrement.dim).toBe(true);
      expect(out.increment.dim).toBe(true);
    }
  });

  it('measures vofs off the INCREMENT icon and truncates it to an int (tab_bar.cpp:565)', () => {
    const out = layoutScrollArrows({ ...base, rtl: false });
    // int vofs = (33 - 16) / 2 = 8, not 8.5 and not (33 - 10) / 2.
    expect(out.decrement.y).toBe(8);
    expect(out.increment.y).toBe(8);
  });
});

// A tab's own `text_direction` is INHERITED (`tab_bar.h:77`), so `_shape` takes the layout direction
// (`tab_bar.cpp:358-362`).
describe('shapeTabLabel direction', () => {
  const visual = (rtl: boolean) =>
    visualChars(shapeTabLabel('Hello!', { rtl, locale: '' }, { fontSizePx: 16 }).lines[0]!);

  it('draws "!" first under an RTL layout', () => {
    expect(visual(true)).toBe('!Hello');
  });

  it('draws the title as written under an LTR layout', () => {
    expect(visual(false)).toBe('Hello!');
  });
});

// A `TextLine` never breaks (tab_bar.h:79).
describe('shapeTabLabel — a line break', () => {
  it('keeps the title on one line', () => {
    const layout = shapeTabLabel('One\nTwo', { rtl: false, locale: '' }, { fontSizePx: 16 });
    expect(layout.lines.map((line) => line.text)).toEqual(['One\nTwo']);
  });
});

describe('the two widths of a tab when tab_hovered is wider than tab_unselected', () => {
  const widerHovered = {
    ...TABLE_BOXES.tab_hovered!,
    contentMargin: { left: 50, top: 4, right: 50, bottom: 4 },
  };
  const { left, right } = TABLE_BOXES.tab_unselected!.contentMargin;

  function unselectedTab() {
    const props: TabBarProperties = controlProps({
      name: 'T',
      currentTab: 0,
      tabs: [
        { title: '', tooltip: '', disabled: false },
        { title: '', tooltip: '', disabled: false },
      ],
    });
    const n = withThemeItems({
      ...solveNode(),
      path: 'T',
      node: controlNode('T', 'TabBar', props),
      styleBoxes: { tab_hovered: widerHovered },
    });
    return tabBarModel(n, nativeTheme(1)).computed[1]!;
  }

  it('sizes the minimum by the box of the tab state (tab_bar.cpp:60-70)', () => {
    expect(unselectedTab().minimumWidth).toBe(left + right);
  });

  it('sizes the drawn tab by the wider of tab_hovered and tab_unselected (tab_bar.cpp:1757-1768)', () => {
    expect(unselectedTab().naturalWidth).toBe(100);
  });
});

describe('the colours of a disabled current tab (tab_bar.cpp:556-561)', () => {
  function currentTab() {
    const props: TabBarProperties = controlProps({
      name: 'T',
      currentTab: 0,
      tabs: [{ title: 'A', tooltip: '', disabled: true }],
    });
    // The two icon colours are equal in the default theme, so a theme sets them apart.
    const themed = withThemeItems({ ...solveNode(), path: 'T', node: controlNode('T', 'TabBar', props) });
    const n = { ...themed, colors: { ...themed.colors, icon_disabled_color: { r: 1, g: 0, b: 0, a: 1 } } };
    return { n, tab: tabBarModel(n, nativeTheme(1)).computed[0]! };
  }

  it('draws the disabled box', () => {
    const { n, tab } = currentTab();
    expect(tab.style).toBe(pickTabStyleBox(n.styleBoxes, 'disabled'));
  });

  it('draws the title in font_selected_color', () => {
    const { n, tab } = currentTab();
    expect(tab.fontColor).toEqual(tabBarFontColor(n.colors, 'selected'));
  });

  it('draws the icon in icon_selected_color', () => {
    const { n, tab } = currentTab();
    expect(tab.iconColor).toEqual(tabBarIconColor(n.colors, 'selected'));
  });
});
