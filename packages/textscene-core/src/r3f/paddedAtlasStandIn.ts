import { useMemo } from 'react';
import type * as THREE from 'three';
import { isLiveTarget, unrenderedTexel } from './liveTargets';
import { holdUntilReleased, useDisposeOnRelease } from './useDisposeOnRelease';
import { perObject } from '@textscene/utils/perObject';
import type { AtlasSourceModel } from '../resources/tileset/types';
import type { ImageSize } from '../resources/formats/image/imagePixels';
import { paddedAtlasSize } from '../resources/tileset/paddedAtlas';
import { colourDataTexture } from '../resources/textures/colourDataTexture';
import { HOLD_TEXTURE, type HoldableTexture } from '../resources/textures/textureHold';
import { texture2DPlaceholder } from '../resources/textures/texture2DPlaceholder';
import type { Texture2DResult } from '../resources/useTexture2D';

interface AtlasStandIn {
  texture: THREE.Texture;
  needsPadding: boolean;
}

// The same player can supply several maps through different AtlasTexture crops.
const snapshotOwner = perObject((_source: AtlasSourceModel) => perObject((_texture: THREE.Texture) => ({})));

/** Null leaves the slot unchanged. The hook holds the stand-in until the last reader releases it. */
export function usePaddedAtlasStandIn(
  slot: Pick<Texture2DResult, 'texture' | 'hasNoImage' | 'animated' | 'getImage'>,
  source: AtlasSourceModel,
  gridSize: ImageSize | undefined
): AtlasStandIn | null {
  const { texture, animated, getImage } = slot;
  const isPadded = source.usesTexturePadding && texture !== null;
  const isUnrenderedTarget = isPadded && isLiveTarget(texture);
  const snapshot = useMemo(() => {
    if (isPadded && animated) {
      const owner = snapshotOwner(source)(texture);
      return holdable(animated.snapshot(owner, getImage ?? (() => animated.getImage())));
    }
    return isUnrenderedTarget && gridSize ? sharedSnapshot(texture, source, gridSize) : null;
  }, [isPadded, animated, getImage, source, isUnrenderedTarget, texture, gridSize]);
  useDisposeOnRelease(snapshot);
  // tile_set.cpp:5625-5629
  if (isPadded && (slot.hasNoImage || (animated && !snapshot))) {
    return { texture: texture2DPlaceholder(), needsPadding: false };
  }
  return snapshot && { texture: snapshot, needsPadding: !!animated };
}

function holdable<T extends HoldableTexture | null>(snapshot: T): T {
  if (snapshot) snapshot[HOLD_TEXTURE] ??= () => holdUntilReleased(snapshot);
  return snapshot;
}

/** Written only by `sharedSnapshot`: one stand-in per target and source, dropped when it is disposed. */
const snapshotsOf = perObject((_target: THREE.Texture) => new Map<AtlasSourceModel, THREE.DataTexture>());

/** Every run of a source shares the stand-in, which its last holder's release disposes. */
function sharedSnapshot(
  target: THREE.Texture,
  source: AtlasSourceModel,
  gridSize: ImageSize
): THREE.DataTexture {
  const snapshots = snapshotsOf(target);
  const size = standInSize(source, gridSize);
  const held = snapshots.get(source);
  // A target resized or made transparent before its first render pads anew, as Godot reads its image then.
  if (held && padsAlike(held, size, unrenderedTexel(target))) return held;
  const snapshot = holdable(unrenderedSnapshot(target, size));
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
function standInSize(source: AtlasSourceModel, gridSize: ImageSize): ImageSize {
  const padded = paddedAtlasSize(source, gridSize);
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
