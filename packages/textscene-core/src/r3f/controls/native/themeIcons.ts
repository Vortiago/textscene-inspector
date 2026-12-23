/**
 * Godot 4.6.3's default-theme SVG icons (`scene/theme/icons/`, unmodified) for the native (WebGL)
 * Control painters, as base64 `data:` URLs so the bytes round-trip without escaping `<`, `"` and
 * `#`. A filename less its extension is the key `default_theme.cpp` binds with `set_icon`
 * (`default_theme_icons_builders.py`). Licence: Godot Engine, MIT, see THIRD-PARTY-NOTICES.md.
 */

import {
  CHECKED_B64,
  CHECKED_DISABLED_B64,
  UNCHECKED_B64,
  UNCHECKED_DISABLED_B64,
  RADIO_CHECKED_B64,
  RADIO_CHECKED_DISABLED_B64,
  RADIO_UNCHECKED_B64,
  RADIO_UNCHECKED_DISABLED_B64,
  OPTION_BUTTON_ARROW_B64,
  HSPLITTER_B64,
  VSPLITTER_B64,
  SLIDER_GRABBER_B64,
  SLIDER_GRABBER_DISABLED_B64,
  HSLIDER_TICK_B64,
  VSLIDER_TICK_B64,
  TOGGLE_ON_B64,
  TOGGLE_OFF_B64,
  TOGGLE_ON_DISABLED_B64,
  TOGGLE_OFF_DISABLED_B64,
  TOGGLE_ON_MIRRORED_B64,
  TOGGLE_OFF_MIRRORED_B64,
  TOGGLE_ON_DISABLED_MIRRORED_B64,
  TOGGLE_OFF_DISABLED_MIRRORED_B64,
  ARROW_DOWN_B64,
  ARROW_UP_B64,
  ARROW_RIGHT_B64,
  ARROW_LEFT_B64,
  REGION_UNFOLDED_B64,
  TEXT_EDIT_TAB_B64,
  TEXT_EDIT_SPACE_B64,
  SCROLL_HINT_VERTICAL_B64,
  SCROLL_HINT_HORIZONTAL_B64,
  TAB_BAR_CLOSE_B64,
  TAB_BAR_SCROLL_RIGHT_B64,
  TAB_BAR_SCROLL_LEFT_B64,
  MINI_CHECKERBOARD_B64,
  COLOR_PICKER_OVERBRIGHT_B64,
  COLOR_PICKER_CURSOR_B64,
  COLOR_PICKER_CURSOR_BG_B64,
  COLOR_SCRIPT_B64,
  COLOR_PICKER_MENU_B64,
  COLOR_PICKER_PIPETTE_B64,
  COLOR_PICKER_SHAPE_RECT_B64,
  COLOR_PICKER_SHAPE_RECT_WHEEL_B64,
  COLOR_PICKER_SHAPE_CIRCLE_B64,
  COLOR_PICKER_BAR_ARROW_B64,
  ADD_B64,
  GRAPH_EDIT_ZOOM_OUT_B64,
  GRAPH_EDIT_ZOOM_IN_B64,
  GRAPH_EDIT_ZOOM_RESET_B64,
  GRAPH_EDIT_GRID_TOGGLE_B64,
  GRAPH_EDIT_MINIMAP_TOGGLE_B64,
  GRAPH_EDIT_SNAPPING_TOGGLE_B64,
  GRAPH_EDIT_LAYOUT_B64,
  GRAPH_EDIT_MINIMAP_RESIZER_B64,
  FILE_DIALOG_PARENT_FOLDER_B64,
  FILE_DIALOG_RELOAD_B64,
  FILE_DIALOG_FAVORITE_B64,
  FILE_DIALOG_CREATE_FOLDER_B64,
  FILE_DIALOG_TOGGLE_HIDDEN_B64,
  FILE_DIALOG_THUMBNAIL_MODE_B64,
  FILE_DIALOG_LIST_MODE_B64,
  FILE_DIALOG_TOGGLE_FILENAME_FILTER_B64,
  FILE_DIALOG_SORT_B64,
  FILE_DIALOG_FAVORITE_UP_B64,
  FILE_DIALOG_FAVORITE_DOWN_B64,
  FILE_DIALOG_FOLDER_B64,
  FILE_DIALOG_FILE_B64,
  FILE_DIALOG_FOLDER_THUMBNAIL_B64,
  FILE_DIALOG_FILE_THUMBNAIL_B64,
} from '../../../godot/scene/defaultTheme/icons';
import type { FileDialogListIcon, FileDialogThemeIcon } from '../../../godot/scene/fileDialog';

export function svgDataUrl(base64: string): string {
  return `data:image/svg+xml;base64,${base64}`;
}

/** Written only by `vendoredIcon`, at module load. Never cleared: the icons live as long as the page. */
const svgUrlByKey = new Map<string, string>();
const keyBySvgUrl = new Map<string, string>();

/**
 * The `data:` SVG URL of the Godot icon `scene/theme/icons/<key>.svg`, recorded so the bake can
 * rasterise it and `themeIconSource` can find its raster. A key names one SVG.
 */
export function vendoredIcon(key: string, base64: string): string {
  const url = svgDataUrl(base64);
  const known = svgUrlByKey.get(key);
  if (known !== undefined && known !== url)
    throw new Error(`expected one SVG for the icon key ${key}, got two`);
  svgUrlByKey.set(key, url);
  keyBySvgUrl.set(url, key);
  return url;
}

/** Each vendored icon's key and SVG URL, in the order the modules registered them. */
export function vendoredIconSvgUrls(): ReadonlyMap<string, string> {
  return svgUrlByKey;
}

/** The key of a vendored icon's SVG URL, or undefined for any other URL. */
export function vendoredIconKey(svgUrl: string): string | undefined {
  return keyBySvgUrl.get(svgUrl);
}

/** CheckBox's eight icon draw states: `default_theme.cpp:288-295`. */
export interface CheckBoxIcons {
  checked: string;
  checkedDisabled: string;
  unchecked: string;
  uncheckedDisabled: string;
  radioChecked: string;
  radioCheckedDisabled: string;
  radioUnchecked: string;
  radioUncheckedDisabled: string;
}

export const CHECK_BOX_ICONS: CheckBoxIcons = {
  checked: vendoredIcon('checked', CHECKED_B64),
  checkedDisabled: vendoredIcon('checked_disabled', CHECKED_DISABLED_B64),
  unchecked: vendoredIcon('unchecked', UNCHECKED_B64),
  uncheckedDisabled: vendoredIcon('unchecked_disabled', UNCHECKED_DISABLED_B64),
  radioChecked: vendoredIcon('radio_checked', RADIO_CHECKED_B64),
  radioCheckedDisabled: vendoredIcon('radio_checked_disabled', RADIO_CHECKED_DISABLED_B64),
  radioUnchecked: vendoredIcon('radio_unchecked', RADIO_UNCHECKED_B64),
  radioUncheckedDisabled: vendoredIcon('radio_unchecked_disabled', RADIO_UNCHECKED_DISABLED_B64),
};

/** OptionButton's single icon: `default_theme.cpp:235`. */
interface OptionButtonIcons {
  arrow: string;
}

export const OPTION_BUTTON_ICONS: OptionButtonIcons = {
  arrow: vendoredIcon('option_button_arrow', OPTION_BUTTON_ARROW_B64),
};

/** SplitContainer family's single grabber icon, per axis: `default_theme.cpp:1244-1247`. */
interface SplitContainerIcons {
  hsplitter: string;
  vsplitter: string;
}

export const SPLIT_CONTAINER_ICONS: SplitContainerIcons = {
  hsplitter: vendoredIcon('hsplitter', HSPLITTER_B64),
  vsplitter: vendoredIcon('vsplitter', VSPLITTER_B64),
};

/**
 * HSlider/VSlider's `grabber`/`grabber_disabled` icons, identical for both orientations
 * (`default_theme.cpp:589-591,604-606`). The `grabber_highlight` hover variant (`:589-592,604-607`)
 * is not vended, since a static previewer draws no hover state.
 */
interface SliderGrabberIcons {
  grabber: string;
  grabberDisabled: string;
}

export const SLIDER_GRABBER_ICONS: SliderGrabberIcons = {
  grabber: vendoredIcon('slider_grabber', SLIDER_GRABBER_B64),
  grabberDisabled: vendoredIcon('slider_grabber_disabled', SLIDER_GRABBER_DISABLED_B64),
};

/** HSlider/VSlider's single `tick` icon, per axis (`default_theme.cpp:592,607`). */
interface SliderTickIcons {
  hslider: string;
  vslider: string;
}

export const SLIDER_TICK_ICONS: SliderTickIcons = {
  hslider: vendoredIcon('hslider_tick', HSLIDER_TICK_B64),
  vslider: vendoredIcon('vslider_tick', VSLIDER_TICK_B64),
};

/**
 * CheckButton's eight icon draw states: the four plain (`default_theme.cpp:327-330`) and their RTL
 * twins (`:332-335`), separate SVGs rather than a flip. `CheckButton::_notification` selects the
 * twins whole under `is_layout_rtl()` (`check_button.cpp:109-120`).
 */
export interface CheckButtonIcons {
  checked: string;
  checkedDisabled: string;
  unchecked: string;
  uncheckedDisabled: string;
  checkedMirrored: string;
  checkedDisabledMirrored: string;
  uncheckedMirrored: string;
  uncheckedDisabledMirrored: string;
}

export const CHECK_BUTTON_ICONS: CheckButtonIcons = {
  checked: vendoredIcon('toggle_on', TOGGLE_ON_B64),
  checkedDisabled: vendoredIcon('toggle_on_disabled', TOGGLE_ON_DISABLED_B64),
  unchecked: vendoredIcon('toggle_off', TOGGLE_OFF_B64),
  uncheckedDisabled: vendoredIcon('toggle_off_disabled', TOGGLE_OFF_DISABLED_B64),
  checkedMirrored: vendoredIcon('toggle_on_mirrored', TOGGLE_ON_MIRRORED_B64),
  checkedDisabledMirrored: vendoredIcon('toggle_on_disabled_mirrored', TOGGLE_ON_DISABLED_MIRRORED_B64),
  uncheckedMirrored: vendoredIcon('toggle_off_mirrored', TOGGLE_OFF_MIRRORED_B64),
  uncheckedDisabledMirrored: vendoredIcon('toggle_off_disabled_mirrored', TOGGLE_OFF_DISABLED_MIRRORED_B64),
};

/** Every vendored CheckButton icon shares this authored size (`toggle_on.svg` et al, 32x16). */
export const CHECK_BUTTON_ICON_NATURAL_SIZE = { x: 32, y: 16 };

/**
 * FoldableContainer's four fold-state arrows (`default_theme.cpp:1329-1332`). `_get_title_icon`
 * (`foldable_container.cpp:428-435`) reaches `expanded_arrow_mirrored` through `title_position`,
 * and never picks the RTL-only `folded_arrow_mirrored` here.
 */
interface FoldableContainerIcons {
  expandedArrow: string;
  expandedArrowMirrored: string;
  foldedArrow: string;
  foldedArrowMirrored: string;
}

export const FOLDABLE_CONTAINER_ICONS: FoldableContainerIcons = {
  expandedArrow: vendoredIcon('arrow_down', ARROW_DOWN_B64),
  expandedArrowMirrored: vendoredIcon('arrow_up', ARROW_UP_B64),
  foldedArrow: vendoredIcon('arrow_right', ARROW_RIGHT_B64),
  foldedArrowMirrored: vendoredIcon('arrow_left', ARROW_LEFT_B64),
};

/**
 * CodeEdit's fold-gutter icons (`default_theme.cpp:496-499`). Only `can_fold` and
 * `can_fold_code_region` (`default_theme.cpp:496,498`) are vended: nothing in a `.tscn` folds a line.
 * `can_fold` is `arrow_down.svg`, the asset of FoldableContainer's `expanded_arrow`.
 */
interface CodeEditFoldIcons {
  canFold: string;
  canFoldCodeRegion: string;
}

export const CODE_EDIT_FOLD_ICONS: CodeEditFoldIcons = {
  canFold: vendoredIcon('arrow_down', ARROW_DOWN_B64),
  canFoldCodeRegion: vendoredIcon('region_unfolded', REGION_UNFOLDED_B64),
};

/** The `draw_tabs` and `draw_spaces` glyphs, bound to the same keys and icons in TextEdit and CodeEdit (`default_theme.cpp:457-458,491-492`). */
interface TextEditGlyphIcons {
  tab: string;
  space: string;
}

export const TEXT_EDIT_GLYPH_ICONS: TextEditGlyphIcons = {
  tab: vendoredIcon('text_edit_tab', TEXT_EDIT_TAB_B64),
  space: vendoredIcon('text_edit_space', TEXT_EDIT_SPACE_B64),
};

/** ScrollContainer's edge fades, which `_update_scroll_hints` shows where content continues past an edge (`default_theme.cpp:667-668`). */
interface ScrollHintIcons {
  vertical: string;
  horizontal: string;
}

export const SCROLL_HINT_ICONS: ScrollHintIcons = {
  vertical: vendoredIcon('scroll_hint_vertical', SCROLL_HINT_VERTICAL_B64),
  horizontal: vendoredIcon('scroll_hint_horizontal', SCROLL_HINT_HORIZONTAL_B64),
};

export const SCROLL_HINT_ICON_SIZES = {
  vertical: { x: 32, y: 24 },
  horizontal: { x: 24, y: 32 },
};

/**
 * TabBar's close and scroll-arrow icons (`default_theme.cpp:1034,1036,1039`). `TabContainer` reuses
 * the TabBar painter. The `_highlight` hover pair (`:1035,1037`) is not vended, since a static
 * previewer draws no hover state.
 */
interface TabBarIcons {
  close: string;
  incrementScroll: string;
  decrementScroll: string;
}

export const TAB_BAR_ICONS: TabBarIcons = {
  close: vendoredIcon('close', TAB_BAR_CLOSE_B64),
  incrementScroll: vendoredIcon('scroll_button_right', TAB_BAR_SCROLL_RIGHT_B64),
  decrementScroll: vendoredIcon('scroll_button_left', TAB_BAR_SCROLL_LEFT_B64),
};

/** Every vendored TabBar icon's authored size (16x16). Every read scales it by the theme scale. */
export const TAB_BAR_ICON_SIZE = 16;

/** ColorPicker's/ColorPickerButton's checkerboard, overbright and cursor icons: `default_theme.cpp:1096,1098,1100-1101,1133`. */
export const MINI_CHECKERBOARD_ICON = vendoredIcon('mini_checkerboard', MINI_CHECKERBOARD_B64);
export const COLOR_PICKER_OVERBRIGHT_ICON = vendoredIcon(
  'color_picker_overbright',
  COLOR_PICKER_OVERBRIGHT_B64
);

/** `color_picker_overbright.svg`'s authored size, 16x16. */
export const COLOR_PICKER_OVERBRIGHT_ICON_SIZE = 16;
export const COLOR_SCRIPT_ICON = vendoredIcon('script', COLOR_SCRIPT_B64);
export const COLOR_PICKER_CURSOR_ICON = vendoredIcon('color_picker_cursor', COLOR_PICKER_CURSOR_B64);
export const COLOR_PICKER_CURSOR_BG_ICON = vendoredIcon('color_picker_cursor_bg', COLOR_PICKER_CURSOR_BG_B64);

/** The checkerboard tile's own natural size: 16x16. */
export const MINI_CHECKERBOARD_SIZE = { x: 16, y: 16 };

/** ColorPicker's button and bar icons (`default_theme.cpp:1088-1101`). */
export const COLOR_PICKER_MENU_ICON = vendoredIcon('tabs_menu_hl', COLOR_PICKER_MENU_B64);
export const COLOR_PICKER_PIPETTE_ICON = vendoredIcon('color_picker_pipette', COLOR_PICKER_PIPETTE_B64);
/** The `btn_shape` icons, by their theme item names. */
export const COLOR_PICKER_SHAPE_ICONS = {
  shape_rect: vendoredIcon('picker_shape_rectangle', COLOR_PICKER_SHAPE_RECT_B64),
  shape_rect_wheel: vendoredIcon('picker_shape_rectangle_wheel', COLOR_PICKER_SHAPE_RECT_WHEEL_B64),
  shape_circle: vendoredIcon('picker_shape_circle', COLOR_PICKER_SHAPE_CIRCLE_B64),
} as const;
export const COLOR_PICKER_BAR_ARROW_ICON = vendoredIcon('color_picker_bar_arrow', COLOR_PICKER_BAR_ARROW_B64);

export const COLOR_PICKER_ADD_PRESET_ICON = vendoredIcon('add', ADD_B64);

/** The size every ColorPicker button icon above shares, `add` included: 16x16, scaled by the project theme scale at each read (`scaledIconSize`). */
export const COLOR_PICKER_BUTTON_ICON_SIZE = 16;

/** The cursor icons' own natural size: both 12x12. */
export const COLOR_PICKER_CURSOR_SIZE = 12;

/** GraphEdit's seven toolbar icons, keyed by its own theme keys: `default_theme.cpp:1279-1285`. */
interface GraphEditIcons {
  zoomOut: string;
  zoomIn: string;
  zoomReset: string;
  gridToggle: string;
  minimapToggle: string;
  snappingToggle: string;
  layout: string;
}

export const GRAPH_EDIT_ICONS: GraphEditIcons = {
  zoomOut: vendoredIcon('zoom_less', GRAPH_EDIT_ZOOM_OUT_B64),
  zoomIn: vendoredIcon('zoom_more', GRAPH_EDIT_ZOOM_IN_B64),
  zoomReset: vendoredIcon('zoom_reset', GRAPH_EDIT_ZOOM_RESET_B64),
  gridToggle: vendoredIcon('grid_toggle', GRAPH_EDIT_GRID_TOGGLE_B64),
  minimapToggle: vendoredIcon('grid_minimap', GRAPH_EDIT_MINIMAP_TOGGLE_B64),
  snappingToggle: vendoredIcon('grid_snap', GRAPH_EDIT_SNAPPING_TOGGLE_B64),
  layout: vendoredIcon('grid_layout', GRAPH_EDIT_LAYOUT_B64),
};

/** GraphEditMinimap's own single icon: `default_theme.cpp:1349`. */
export const GRAPH_EDIT_MINIMAP_RESIZER_ICON = vendoredIcon('resizer_nw', GRAPH_EDIT_MINIMAP_RESIZER_B64);

/** Every GraphEdit/GraphEditMinimap icon above shares this authored size: 16x16, scaled by the project theme scale at each read (`scaledIconSize`). */
export const GRAPH_EDIT_ICON_SIZE = 16;

/** The vendored default of each `FileDialog` theme icon the toolbar buttons show (`default_theme.cpp:702-716`). `back_folder` and `forward_folder` are `arrow_left.svg` and `arrow_right.svg`. */
export const FILE_DIALOG_ICON_URLS: Readonly<Record<FileDialogThemeIcon, string>> = {
  back_folder: vendoredIcon('arrow_left', ARROW_LEFT_B64),
  forward_folder: vendoredIcon('arrow_right', ARROW_RIGHT_B64),
  parent_folder: vendoredIcon('folder_up', FILE_DIALOG_PARENT_FOLDER_B64),
  reload: vendoredIcon('reload', FILE_DIALOG_RELOAD_B64),
  favorite: vendoredIcon('favorite', FILE_DIALOG_FAVORITE_B64),
  create_folder: vendoredIcon('folder_create', FILE_DIALOG_CREATE_FOLDER_B64),
  toggle_hidden: vendoredIcon('visibility_visible', FILE_DIALOG_TOGGLE_HIDDEN_B64),
  thumbnail_mode: vendoredIcon('file_mode_thumbnail', FILE_DIALOG_THUMBNAIL_MODE_B64),
  list_mode: vendoredIcon('file_mode_list', FILE_DIALOG_LIST_MODE_B64),
  toggle_filename_filter: vendoredIcon('toggle_filename_filter', FILE_DIALOG_TOGGLE_FILENAME_FILTER_B64),
  sort: vendoredIcon('sort', FILE_DIALOG_SORT_B64),
  favorite_up: vendoredIcon('move_up', FILE_DIALOG_FAVORITE_UP_B64),
  favorite_down: vendoredIcon('move_down', FILE_DIALOG_FAVORITE_DOWN_B64),
};

/** The vendored default of each icon the file list draws for a folder or a file (`file_dialog.cpp:933-940,1016-1040`). */
export const FILE_DIALOG_LIST_ICON_URLS: Readonly<Record<FileDialogListIcon, string>> = {
  folder: vendoredIcon('folder', FILE_DIALOG_FOLDER_B64),
  file: vendoredIcon('file', FILE_DIALOG_FILE_B64),
  folder_thumbnail: vendoredIcon('folder_thumbnail', FILE_DIALOG_FOLDER_THUMBNAIL_B64),
  file_thumbnail: vendoredIcon('file_thumbnail', FILE_DIALOG_FILE_THUMBNAIL_B64),
};
