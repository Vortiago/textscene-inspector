/** `size = Size2i(512, 512)` (`noise_texture_2d.h:54`). */
export const NOISE_TEXTURE_2D_DEFAULT_SIZE = 512;

/** `seamless_blend_skirt = 0.1` (`noise_texture_2d.h:59`). */
export const NOISE_TEXTURE_2D_DEFAULT_BLEND_SKIRT = 0.1;

/** `width = 64`, `height = 64` and `depth = 64` (`noise_texture_3d.h:52-54`). */
export const NOISE_TEXTURE_3D_DEFAULT_SIZE = 64;

/** `seamless_blend_skirt = 0.1` (`noise_texture_3d.h:57`). */
export const NOISE_TEXTURE_3D_DEFAULT_BLEND_SKIRT = 0.1;

/** `set_width` and `set_height` refuse an axis below 1 (`noise_texture_2d.cpp:243`, `:252`). */
export const NOISE_TEXTURE_2D_SIZE_RANGE = { min: 1 } as const;

/** `set_seamless_blend_skirt` refuses a skirt outside 0 to 1 (`noise_texture_2d.cpp:309`). */
export const NOISE_TEXTURE_2D_BLEND_SKIRT_RANGE = { min: 0, max: 1 } as const;

/** `set_width`, `set_height` and `set_depth` refuse an axis below 1 (`noise_texture_3d.cpp:236-254`). */
export const NOISE_TEXTURE_3D_SIZE_RANGE = { min: 1 } as const;

/** `set_seamless_blend_skirt` refuses a skirt outside 0.05 to 1 (`noise_texture_3d.cpp:288`). */
export const NOISE_TEXTURE_3D_BLEND_SKIRT_RANGE = { min: 0.05, max: 1 } as const;
