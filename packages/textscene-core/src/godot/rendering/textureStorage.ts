/** Godot's default textures are 4 by 4 texels of one level, 4 deep in 3D (`texture_storage.cpp:85`). */
export const TEXTURE_STORAGE_DEFAULT_SIZE = 4;

/** The D16 depth default holds the half float 1.0 (`texture_storage.cpp:174-181`). */
export const TEXTURE_STORAGE_UNBOUND_DEPTH = 0x3c00 / 0xffff;

/** The RGBA8 texel of each default texture, every texel of a 4 by 4 texture (`texture_storage.cpp:85`). */
export const TEXTURE_STORAGE_DEFAULT_TEXELS = {
  white: [255, 255, 255, 255],
  black: [0, 0, 0, 255],
  transparent: [0, 0, 0, 0],
  normal: [128, 128, 255, 255],
  anisotropy: [255, 128, 255, 255],
} as const;

/** The default canvas texture has no diffuse map, so its size is 1 by 1 (`texture_storage.cpp:751-752`). */
export const TEXTURE_STORAGE_DEFAULT_CANVAS_TEXTURE_SIZE = { width: 1, height: 1 } as const;

/**
 * The levels of a back buffer: Godot's halvings down to 1 by 1, not the levels with the base
 * (`texture_storage.cpp:3669`, `image.cpp:2863`).
 * @perFrame
 */
export const backBufferLevelCount = (width: number, height: number) =>
  Math.max(Math.floor(Math.log2(Math.max(width, height))), 1);
