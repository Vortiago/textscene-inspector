/** A held texture's pixels as Godot's image holds them: RGBA8 sRGB bytes, the top row first. */

import * as THREE from 'three';
import { AnimatedTextureProxy } from '../../resources/textures/animatedtexture/proxy.js';
import { readImagePixels, type ImagePixels } from '../../resources/formats/image/imagePixels.js';
import { isLiveTarget, liveTargetPixels } from '../liveTargets.js';
import { perObject } from '@textscene/utils/perObject';
import { isBottomUp, reverseRowsInPlace, reversedRows } from '../../utils/reversedRows.js';

export interface GodotImage {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

/**
 * Each texture's last read, so an atlas rebuild reads again only a texture whose pixels changed:
 * a read of a decoded image is a GPU readback. Undefined when the pixels cannot be read, as before
 * the image decodes.
 */
const godotImage = perObject(readGodotImage, {
  stamp: ({ version }) => version,
  // A direct read borrows bytes a decal-atlas copy can detach. Only conversions and readbacks need caching.
  keeps: (pixels, texture) => !pixels || pixels.data !== (texture.image as { data?: unknown } | null)?.data,
});

function readGodotImage(texture: THREE.Texture): GodotImage | undefined {
  if (!readsAsBytes(texture)) return undefined;
  const pixels = readImagePixels(texture.image);
  if (!pixels) return undefined;
  return isBottomUp(texture) ? topRowFirst(pixels) : pixels;
}

/**
 * A live target's pixels now, read at each call, as Godot copies the target's texels into an atlas
 * at each rebuild (`texture_storage.cpp:3216`). Its version never moves, so a cached read would
 * keep the first frame.
 */
function readLiveTargetImage(texture: THREE.Texture): GodotImage | undefined {
  if (!readsAsBytes(texture)) return undefined;
  const pixels = liveTargetPixels(texture);
  // In place: the readback is this call's own buffer.
  if (pixels) reverseRowsInPlace(pixels.data, pixels.width, pixels.height);
  return pixels;
}

function topRowFirst({ width, height, data }: ImagePixels): GodotImage {
  return { width, height, data: reversedRows(data, width, height) };
}

/**
 * Whether `readImagePixels` gives `texture` as RGBA8 bytes: its own bytes, or half floats it clamps
 * to bytes. A float or a one- or two-channel array would copy into the atlas with the wrong stride.
 */
function readsAsBytes({ format, type }: THREE.Texture): boolean {
  return format === THREE.RGBAFormat && (type === THREE.UnsignedByteType || type === THREE.HalfFloatType);
}

/** The textures of `textures` whose pixels can be read, each with its image, in the order given. */
export function readableTextures(
  textures: readonly THREE.Texture[]
): { texture: THREE.Texture; image: GodotImage }[] {
  return textures.flatMap((texture) => {
    const source = texture instanceof AnimatedTextureProxy ? (texture.pixelsForAtlas ?? texture) : texture;
    const image = isLiveTarget(source) ? readLiveTargetImage(source) : godotImage(source);
    return image ? [{ texture, image }] : [];
  });
}
