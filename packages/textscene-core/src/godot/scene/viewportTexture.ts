import type { Vector2 } from '../math/vector.js';

/** `ViewportTexture::get_size` while no viewport is set (`viewport.cpp:150-166`). */
export const VIEWPORT_TEXTURE_NO_VIEWPORT_SIZE: Readonly<Vector2> = Object.freeze({ x: 0, y: 0 });
