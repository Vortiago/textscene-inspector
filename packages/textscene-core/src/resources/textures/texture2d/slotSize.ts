import type { ResourceSnapshot, ScopedReference } from '../../reading';
import type { Texture2DSize } from '../../texture2DSize';
import { SET_UP_VIEWPORT_PATH } from '../viewporttexture/kind';
import { KNOWN_TEXTURE_2D_SIZE } from './sizeAtLoad';

/** The size of the viewport a set-up ViewportTexture names, null until the viewport publishes it. */
export type ViewportSizeOf = (viewportPath: string) => Texture2DSize | null;

/** For code with no hooks. Null while a file it needs loads, and for a reference that holds no texture. */
export function texture2DSlotSize(
  snapshot: ResourceSnapshot,
  reference: ScopedReference,
  viewportSizeOf: ViewportSizeOf
): Texture2DSize | null {
  // A wrapper forwards no size change from a ViewportTexture, so only a direct slot reads the viewport.
  const viewportPath = snapshot.read(reference, SET_UP_VIEWPORT_PATH).value;
  if (viewportPath !== null) return viewportSizeOf(viewportPath);
  return snapshot.read(reference, KNOWN_TEXTURE_2D_SIZE).value;
}
