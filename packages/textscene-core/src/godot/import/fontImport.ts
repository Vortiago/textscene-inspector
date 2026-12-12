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

/** The `info` charset names a text descriptor accepts, by encoding number (`font.cpp:1831-1851`). */
export const BMFONT_OEM_ENCODING_BY_CHARSET_NAME: Readonly<Record<string, number>> = {
  '': 2,
  ASCII: 2,
  ANSI: 2,
  ARABIC: 6,
  BALTIC: 7,
  EASTEUROPE: 0,
  GREEK: 3,
  HEBREW: 5,
  RUSSIAN: 1,
  TURKISH: 4,
  VIETNAMESE: 8,
};

/** The charset byte of a binary `info` block, by encoding number (`font.cpp:1526-1566`). */
export const BMFONT_OEM_ENCODING_BY_CHARSET_BYTE: Readonly<Record<number, number>> = {
  0x00: 2,
  0xb2: 6,
  0xba: 7,
  0xee: 0,
  0xa1: 3,
  0xb1: 5,
  0xcc: 1,
  0xa2: 4,
  0xa3: 8,
};
