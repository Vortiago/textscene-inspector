/**
 * The importers a font's sidecar names. Their `[params]` become the FontFile's properties
 * (`resource_importer_dynamic_font.cpp:150-200`, `resource_importer_bmfont.cpp:98`).
 */

/** The importer of a raw TrueType, OpenType or WOFF font (`resource_importer_dynamic_font.cpp`). */
export const DYNAMIC_FONT_IMPORTER = 'font_data_dynamic';

/** The importer of a BMFont descriptor (`resource_importer_bmfont.cpp`). */
export const BMFONT_IMPORTER = 'font_data_bmfont';

/** The fixed size of a descriptor whose `info size` is 0 or absent (`font.cpp:1478`). */
export const BMFONT_DEFAULT_FIXED_SIZE = 16;

/** The encoding number of a descriptor with no OEM charset (`font.cpp:1497,1807`). */
export const BMFONT_NO_OEM_ENCODING = 9;

/** Godot's importer extensions that `FontFace` decodes, not `.ttc` `.otc` `.pfb` `.pfm` (`:47-58`). */
export const DYNAMIC_FONT_IMPORTER_EXTENSIONS = ['.ttf', '.otf', '.woff', '.woff2'] as const;
