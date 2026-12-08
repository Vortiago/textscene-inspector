/** `file:NAME` of each constant a slice declares with a Godot cite that is not an engine value, and why. */
export const NOT_ENGINE_VALUES: Readonly<Record<string, string>> = {
  'linter/validators/intSlot.ts:INT_SLOT_CITE':
    'the constant is a cite string for a diagnostic, not an engine value',
  'r3f/components/SelectionHighlight.tsx:HIGHLIGHT_COLOR': 'the cite is three.js HelperManager, not Godot',
  'r3f/controls/native/text/strike/png.ts:USER_SIZE_MAX': 'the cite is libpng, which Godot only links',
  'r3f/controls/native/text/svg/contentBox/contentBox.ts:MAX_DEPTH':
    'the cite is ThorVG, which Godot only links',
  'r3f/godotIndirectSpecular.ts:THREE_ENVIRONMENT_DFG':
    "three.js shader text, kept to show where Godot's refraction departs from it",
  'r3f/controls/native/themeIcons.ts:COLOR_PICKER_OVERBRIGHT_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:COLOR_SCRIPT_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:COLOR_PICKER_MENU_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:COLOR_PICKER_PIPETTE_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:COLOR_PICKER_SHAPE_RECT_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:COLOR_PICKER_SHAPE_RECT_WHEEL_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:COLOR_PICKER_SHAPE_CIRCLE_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:COLOR_PICKER_BAR_ARROW_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:ADD_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:GRAPH_EDIT_ZOOM_OUT_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:GRAPH_EDIT_ZOOM_IN_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:GRAPH_EDIT_ZOOM_RESET_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:GRAPH_EDIT_GRID_TOGGLE_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:GRAPH_EDIT_MINIMAP_TOGGLE_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:GRAPH_EDIT_SNAPPING_TOGGLE_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:GRAPH_EDIT_LAYOUT_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:GRAPH_EDIT_MINIMAP_RESIZER_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_PARENT_FOLDER_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_RELOAD_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_FAVORITE_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_CREATE_FOLDER_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_TOGGLE_HIDDEN_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_THUMBNAIL_MODE_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_LIST_MODE_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_TOGGLE_FILENAME_FILTER_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_SORT_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_FAVORITE_UP_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_FAVORITE_DOWN_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_FOLDER_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_FILE_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_FOLDER_THUMBNAIL_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
  'r3f/controls/native/themeIcons.ts:FILE_DIALOG_FILE_THUMBNAIL_B64':
    'the cite names the SVG file the bytes come from, an asset and not an engine value',
};

/** `file:NAME` of each engine constant still declared outside godot/. Move it, then delete its line. */
export const PENDING_MOVES: readonly string[] = [];
