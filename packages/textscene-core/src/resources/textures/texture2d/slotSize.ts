import { resolveViewportTexturePath } from '../../../r3f/viewportTexturePath';
import type { ResourceKind, ResourceSnapshot, ScopedReference } from '../../reading';
import type { Texture2DSize } from '../../texture2DSize';
import { isSetUp } from '../viewporttexture/localToScene';
import { VIEWPORT_TEXTURE_TYPE } from '../viewporttexture/types';
import type { ViewportTargetSize } from '../viewporttexture/viewportTargetSize';
import { KNOWN_TEXTURE_2D_SIZE } from './sizeAtLoad';

/** A ViewportTexture slot whose size is its viewport's, which only the live tree knows. */
class SetUpViewport {
  constructor(readonly viewportPath: string | null) {}
}

// A wrapper forwards no size change from a ViewportTexture, so only a direct slot reads the viewport.
const SLOT_SIZE: ResourceKind<Texture2DSize | SetUpViewport> = {
  name: 'Texture2D slot size',
  accepts: KNOWN_TEXTURE_2D_SIZE.accepts,
  decode: (held, follow) =>
    held.type === VIEWPORT_TEXTURE_TYPE && isSetUp(held)
      ? new SetUpViewport(resolveViewportTexturePath(held.properties.viewport_path))
      : KNOWN_TEXTURE_2D_SIZE.decode(held, follow),
};

/** For code with no hooks. Null while a file it needs loads, and for a reference that holds no texture. */
export function texture2DSlotSize(
  snapshot: ResourceSnapshot,
  reference: ScopedReference,
  consumerPath: string,
  viewportSize: ViewportTargetSize
): Texture2DSize | null {
  const size = snapshot.read(reference, SLOT_SIZE).value;
  if (!(size instanceof SetUpViewport)) return size;
  return size.viewportPath === null ? null : viewportSize(consumerPath, size.viewportPath);
}
