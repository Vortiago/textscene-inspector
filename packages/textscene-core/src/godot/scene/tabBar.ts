/** `TabBar::AlignmentMode` (`scene/gui/tab_bar.h:43-48`), `ALIGNMENT_MAX` left out as a size marker. */
export const TabBarAlignmentMode = {
  LEFT: 0,
  CENTER: 1,
  RIGHT: 2,
} as const;

/** `BIND_THEME_ITEM(Theme::DATA_TYPE_FONT_SIZE, TabBar, font_size)` (`tab_bar.cpp:2179`). */
export const TAB_BAR_THEME_FONT_SIZE_KEY = 'font_size';

/** TabBar's themeable icons (`tab_bar.cpp:2160-2182`). */
export const TAB_BAR_THEME_ICON_NAMES = ['close', 'increment', 'decrement'] as const;
