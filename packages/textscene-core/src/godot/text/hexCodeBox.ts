/** The cells of a hex-code box frame, top to bottom (`text_server.cpp:742`). */
export const HEX_CODE_BOX_CELLS_HIGH = 15;

/** The part of a hex-code box above the baseline (`text_server_adv.cpp:6894`, `text_server.cpp:781`). */
export const HEX_CODE_BOX_ASCENT = 0.85;

/** The part of a hex-code box below the baseline (`text_server_adv.cpp:6892`). */
export const HEX_CODE_BOX_DESCENT = 0.15;

/** The segment bitmask of each hex nibble's digit (`text_server.cpp:745-767`). */
export const HEX_DIGIT_SEGMENTS = [
  0x7e, 0x30, 0x6d, 0x79, 0x33, 0x5b, 0x5f, 0x70, 0x7f, 0x7b, 0x77, 0x1f, 0x4e, 0x3d, 0x4f, 0x47,
] as const;
