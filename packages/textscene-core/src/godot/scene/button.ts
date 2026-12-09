/** `icon_focus_color` (`button.cpp:286-288`). */
export const BUTTON_ICON_FOCUS_COLOR_KEY = 'icon_focus_color';

/** The boxes `Button::_update_theme_item_cache` always measures (`button.cpp:67-93`). */
export const BUTTON_MEASURED_BOX_NAMES = ['normal', 'pressed', 'hover', 'disabled'] as const;

/** The variation of MenuButton that ColorPicker and FileDialog set (`color_picker.cpp:2096,2149,2253`). */
export const FLAT_MENU_BUTTON_VARIATION = 'FlatMenuButton';

/** The variation of Button that FileDialog sets (`file_dialog.cpp:2327-2576`). */
export const FLAT_BUTTON_VARIATION = 'FlatButton';

/** The icon colour item of each draw state (`button.cpp:290-330`). */
export const BUTTON_ICON_COLOR_KEYS = {
  normal: 'icon_normal_color',
  disabled: 'icon_disabled_color',
  pressed: 'icon_pressed_color',
} as const;

/** `font_focus_color`: the text of a focused, enabled Button (`button.cpp:284-285`). */
export const BUTTON_FOCUS_KEYS = { sizeKey: 'font_size', colorKey: 'font_focus_color' } as const;
