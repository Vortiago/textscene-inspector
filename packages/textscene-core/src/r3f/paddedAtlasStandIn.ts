import { useMemo } from 'react';
import type * as THREE from 'three';
import { isLiveTarget, unrenderedTexel } from './liveTargets';
import { useDisposeOnRelease } from './useDisposeOnRelease';
import { perObject } from '@textscene/utils/perObject';
import type { AtlasSourceModel } from '../resources/tileset/types';
import { imageSize, type ImageSize } from '../resources/formats/image/imagePixels';
import { paddedAtlasSize } from '../resources/tileset/paddedAtlas';
import { colourDataTexture } from '../resources/textures/colourDataTexture';
import { texture2DPlaceholder } from '../resources/textures/texture2DPlaceholder';
import type { Texture2DResult } from '../resources/useTexture2D';

const NO_SIZE: ImageSize = { width: 0, height: 0 };

/**
 * The stand-in `source` samples at its padded regions in place of `slot`'s texture, or null for a
 * texture the source samples itself. The caller never disposes the stand-in.
 */
export function usePaddedAtlasStandIn(
  slot: Pick<Texture2DResult, 'texture' | 'hasNoImage' | 'animated' | 'getImage'>,
  source: AtlasSourceModel,
  diffuseSize?: ImageSize
): THREE.Texture | null {
  const { texture, animated, getImage } = slot;
  const isPadded = source.usesTexturePadding && texture !== null;
  const isUnrenderedTarget = isPadded && isLiveTarget(texture);
  const targetSize = isUnrenderedTarget ? (diffuseSize ?? imageSize(texture.image)) : undefined;
  const snapshot = useMemo(() => {
    if (isPadded && animated) return animated.snapshot(source, getImage ?? (() => animated.getImage()));
    return isUnrenderedTarget && texture ? sharedSnapshot(texture, source, targetSize ?? NO_SIZE) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the two extents stand for a size that is a new object each render
  }, [
    isPadded,
    animated,
    getImage,
    source,
    isUnrenderedTarget,
    texture,
    targetSize?.width,
    targetSize?.height,
  ]);
  useDisposeOnRelease(snapshot);
  // Godot pads no image, so the draw samples the empty texture's placeholder (`tile_set.cpp:5626-5629`).
  if (isPadded && (slot.hasNoImage || (animated && !snapshot))) return texture2DPlaceholder();
  return snapshot;
}

/** Written only by `sharedSnapshot`: one stand-in per target and source, dropped when it is disposed. */
const snapshotsOf = perObject((_target: THREE.Texture) => new Map<AtlasSourceModel, THREE.DataTexture>());

/** Every run of a source shares the stand-in, which its last holder's release disposes. */
function sharedSnapshot(
  target: THREE.Texture,
  source: AtlasSourceModel,
  textureSize: ImageSize
): THREE.DataTexture {
  const snapshots = snapshotsOf(target);
  const size = standInSize(source, textureSize);
  const held = snapshots.get(source);
  // A target resized or made transparent before its first render pads anew, as Godot reads its image then.
  if (held && padsAlike(held, size, unrenderedTexel(target))) return held;
  const snapshot = unrenderedSnapshot(target, size);
  snapshot.addEventListener('dispose', () => {
    if (snapshots.get(source) === snapshot) snapshots.delete(source);
  });
  snapshots.set(source, snapshot);
  return snapshot;
}

function padsAlike(
  snapshot: THREE.DataTexture,
  { width, height }: ImageSize,
  texel: readonly number[]
): boolean {
  const { image } = snapshot;
  return (
    image.width === width && image.height === height && texel.every((byte, i) => image.data![i] === byte)
  );
}

/** One texel at least, as GL holds no empty texture. */
function standInSize(source: AtlasSourceModel, textureSize: ImageSize): ImageSize {
  const padded = paddedAtlasSize(source, textureSize);
  return { width: Math.max(padded.width, 1), height: Math.max(padded.height, 1) };
}

/** The padded atlas Godot builds from `target`'s image before the target's first render. */
function unrenderedSnapshot(target: THREE.Texture, { width, height }: ImageSize): THREE.DataTexture {
  const texels = new Uint8Array(width * height * 4);
  // One 32-bit fill, not a texel at a time: a padded atlas can hold a million texels.
  new Uint32Array(texels.buffer).fill(new Uint32Array(Uint8Array.from(unrenderedTexel(target)).buffer)[0]!);
  const snapshot = colourDataTexture(texels, width, height, 'RGBA8');
  // One colour reads the same either way up: marked top row first, the shader path turns no copy of it.
  snapshot.flipY = true;
  snapshot.name = `${target.name}::unrendered`;
  return snapshot;
}
