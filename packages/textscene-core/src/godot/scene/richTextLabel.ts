/** `String::chr(0xfffc)`, which every inline object appends to `txt` (`rich_text_label.cpp:686`). */
export const RICH_TEXT_LABEL_OBJECT_CHAR = '\ufffc';

/** `tag.begins_with("hr")` (`rich_text_label.cpp:5955`). */
export const RICH_TEXT_LABEL_RULE_TAG_PREFIX = 'hr';

/** A list's default bullet (`rich_text_label.cpp:7593`). */
export const RICH_TEXT_LABEL_DEFAULT_BULLET = '•';

/** `tab_size`'s default (`rich_text_label.h:575`). */
export const RICH_TEXT_LABEL_DEFAULT_TAB_SIZE = 4;

/** The font size item of each styled run, read with no fallback to `normal_font_size` (`:3257,3270,3283`). */
export const RICH_TEXT_LABEL_STYLE_FONT_SIZE_KEYS = {
  boldItalic: 'bold_italics_font_size',
  bold: 'bold_font_size',
  italic: 'italics_font_size',
} as const;
