/** `set_width` refuses a width outside 32 to 4096 (`curve_texture.cpp:53`, `:196`), below its hint. */
export const CURVE_TEXTURE_WIDTH_RANGE = { min: 32, max: 4096 } as const;
