/**
 * The size a sized canvas consumer lays out by, from the size Godot reports for its texture
 * (`Texture2DResult.size`). No React.
 */

import type { Vector2 } from '../../godot/math/vector';
import type { ImageSize } from '../formats/image/imagePixels';

/**
 * Null for a size that is zero on a side. A PlaceholderTexture2D can report a negative one, which mirrors.
 *
 * @canonical The size Godot reports for a drawn texture
 */
export function sizeWithArea(size: ImageSize | undefined): Vector2 | null {
  return size && size.width !== 0 && size.height !== 0 ? { x: size.width, y: size.height } : null;
}
