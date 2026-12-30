/** `ColorMode::get_name()` per mode (`color_mode.h:72,94,118,148`). */
export const COLOR_PICKER_COLOR_MODE_DISPLAY_NAMES = ['RGB', 'HSV', 'Linear', 'OKHSL'] as const;

/** `MODE_BUTTON_COUNT` (`color_picker.h:184`). */
export const COLOR_PICKER_MODE_BUTTON_COUNT = 3;

/** `margin = 16 * base_scale` (`color_mode.cpp:187`, `color_picker.cpp:1433`). */
export const COLOR_PICKER_CHANNEL_BAND_HEIGHT = 16;

/** `rect_new`'s share of the sample's height (`color_picker.cpp:1383`). */
export const COLOR_PICKER_SAMPLE_HEIGHT_FRACTION = 0.95;

/** `_reset_sliders_theme`'s `grabber_offset` (`color_picker.cpp:638,648`), at scale 1. */
export const COLOR_PICKER_CHANNEL_GRABBER_OFFSET = 8;

/** The `custom_minimum_size` width of the icon buttons (`color_picker.cpp:122-124,170-172`), at scale 1. */
export const COLOR_PICKER_ICON_BUTTON_WIDTH = 28;

/** `PRESET_COLUMN_COUNT` (`color_picker.h:175`). */
export const COLOR_PICKER_PRESET_COLUMN_COUNT = 9;

/** The constructor's white (`color_picker.cpp:2289`), not the member's black (`color_picker.h:274`). */
export const COLOR_PICKER_DEFAULT_COLOR = 'Color(1, 1, 1, 1)';

/** `Color color;` (`color_picker.h:513`): opaque black. */
export const COLOR_PICKER_BUTTON_DEFAULT_COLOR = 'Color(0, 0, 0, 1)';

// default_theme.cpp:1105
/** The colours of the `color_hue` gradient. */
export const COLOR_PICKER_HUE_STOP_COUNT = 7;

// default_theme.cpp:1124
/** The width of the `color_hue` icon. */
export const COLOR_PICKER_HUE_TEXELS = 800;

/** `WHEEL_RADIUS` (`color_picker_shape.h:173`): the ring's inner radius, as a fraction of the control. */
export const COLOR_PICKER_WHEEL_RADIUS = 0.42;
