import { resolveViewportTexturePath } from '../../../r3f/viewportTexturePath';
import type { ResourceKind, ResourceSnapshot, ScopedReference } from '../../reading';
import { VIEWPORT_TEXTURE_NO_VIEWPORT_SIZE } from '../../../godot/scene/viewportTexture';
import type { Texture2DSize } from '../../texture2DSize';
import { isSetUp } from '../viewporttexture/localToScene';
import { VIEWPORT_TEXTURE_TYPE } from '../viewporttexture/types';
import type { ViewportTargetSize } from '../viewporttexture/viewportTargetSize';
import { KNOWN_TEXTURE_2D_SIZE } from './sizeAtLoad';

/** A ViewportTexture slot whose size is its viewport's, which only the live tree knows. */
class SetUpViewport {
  constructor(readonly viewportPath: string | null) {}
}

// A wrapper forwards no size change (canvas_item.cpp:1786-1796, atlas_texture.cpp:70-85).
const SLOT_SIZE: ResourceKind<Texture2DSize | SetUpViewport> = {
  name: 'Texture2D slot size',
  accepts: KNOWN_TEXTURE_2D_SIZE.accepts,
  decode: (held, follow) =>
    held.type === VIEWPORT_TEXTURE_TYPE && isSetUp(held)
      ? new SetUpViewport(resolveViewportTexturePath(held.properties.viewport_path))
      : KNOWN_TEXTURE_2D_SIZE.decode(held, follow),
};

/** Null while a file loads or a viewport has not published, and for a reference to no texture. */
export function texture2DSlotSize(
  snapshot: ResourceSnapshot,
  reference: ScopedReference,
  consumerPath: string,
  viewportSize: ViewportTargetSize
): Texture2DSize | null {
  const size = snapshot.read(reference, SLOT_SIZE).value;
  if (!(size instanceof SetUpViewport)) return size;
  return size.viewportPath === null
    ? VIEWPORT_TEXTURE_NO_VIEWPORT_SIZE
    : viewportSize(consumerPath, size.viewportPath);
}
