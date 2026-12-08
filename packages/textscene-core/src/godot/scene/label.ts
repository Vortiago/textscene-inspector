/** `paragraph_separator`'s default, unescaped (`label.cpp:158`). */
export const LABEL_PARAGRAPH_SEPARATOR = '\n';

/** `String::chr(0x200B)`, which `Label::_shape` appends to a paragraph (`label.cpp:164`). */
export const LABEL_PARAGRAPH_TERMINATOR = '\u200b';

/** `String::chr(0x2026)`, the fallback of `ellipsis_char` (`label.cpp:294`). */
export const LABEL_DEFAULT_ELLIPSIS_CHAR = '…';
