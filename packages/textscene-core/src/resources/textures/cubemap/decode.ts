import type { LayeredTexels } from '../layeredTexels';
import type { SavedImage } from '../image/kind';
import { decodeImageTexture3D } from '../imagetexture3d/decode';
import { CUBEMAP_FACES } from '../../../godot/scene/cubemap.js';

/** The six faces a Cubemap saves, stacked. Null for another count. Faces of two sizes stack short of six. */
export function decodeCubemapFaces(
  images: readonly SavedImage[]
): LayeredTexels<Uint8Array | Float32Array> | null {
  if (images.length !== CUBEMAP_FACES) return null;
  return decodeImageTexture3D(images);
}
