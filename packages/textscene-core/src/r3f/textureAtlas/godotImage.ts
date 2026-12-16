import * as THREE from 'three';
import { AnimatedTextureProxy } from '../../resources/textures/animatedtexture/proxy.js';
import { imageSize, readImagePixels } from '../../resources/formats/image/imagePixels.js';
import { imageSizeInto, type ImageSize } from '../../resources/formats/image/imageSize.js';
import { isLiveTarget, liveTargetPixels } from '../liveTargets.js';
import { perObject } from '@textscene/utils/perObject';
import { isBottomUp, reverseRowsInPlace, reversedRows } from '../../utils/reversedRows.js';

/** Pixels as Godot's image holds them: RGBA8 sRGB bytes, the top row first. */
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

/** A fresh read of `texture`'s pixels, which `godotImage` caches by version. */
function readGodotImage(texture: THREE.Texture): GodotImage | undefined {
  if (!readsAsBytes(texture)) return undefined;
  const pixels = readImagePixels(texture.image);
  if (!pixels) return undefined;
  return isBottomUp(texture) ? topRowFirst(pixels) : pixels;
}

/** An image as Godot pads it, in its own format (`tile_set.cpp:5637`): half floats stay half floats. */
export interface OwnFormatImage {
  width: number;
  height: number;
  data: GodotImage['data'] | Uint16Array;
}

/** A fresh read of `texture`'s pixels in their own format, top row first. Undefined: unreadable. */
function readOwnFormatImage(texture: THREE.Texture): OwnFormatImage | undefined {
  if (!readsAsBytes(texture)) return undefined;
  const { data } = (texture.image ?? {}) as { data?: unknown };
  if (texture.type !== THREE.HalfFloatType || !(data instanceof Uint16Array)) return readGodotImage(texture);
  const size = imageSize(texture.image);
  if (!size) return undefined;
  return isBottomUp(texture) ? topRowFirst({ ...size, data }) : { ...size, data };
}

export interface OwnFormatInput
  extends ImageSize, Pick<THREE.Texture, 'version' | 'image' | 'flipY' | 'type' | 'format' | 'colorSpace'> {
  readonly texture: THREE.Texture;
  readonly data: unknown;
}

const inputs = perObject((_texture: THREE.Texture) => ({
  current: undefined as OwnFormatInput | undefined,
  width: 0,
  height: 0,
}));

// A decoded image can acquire dimensions before the next upload changes the texture version.
export function ownFormatInput(texture: THREE.Texture): OwnFormatInput {
  const slot = inputs(texture);
  const old = slot.current;
  const { version, image, flipY, type, format, colorSpace } = texture;
  const data = (image as { data?: unknown } | null)?.data;
  const size = imageSizeInto(slot, image);
  const width = size?.width ?? 0;
  const height = size?.height ?? 0;
  if (
    old &&
    old.version === version &&
    old.image === image &&
    old.data === data &&
    old.width === width &&
    old.height === height &&
    old.flipY === flipY &&
    old.type === type &&
    old.format === format &&
    old.colorSpace === colorSpace
  )
    return old;
  slot.current = { texture, version, image, data, width, height, flipY, type, format, colorSpace };
  return slot.current;
}

interface HeldRead {
  holds: number;
  image: OwnFormatImage | undefined;
}

const heldReads = perObject((_input: OwnFormatInput): HeldRead => ({
  holds: 0,
  image: undefined,
}));

export function holdOwnFormatImage(input: OwnFormatInput): {
  image: OwnFormatImage | undefined;
  release: () => void;
} {
  const read = heldReads(input);
  if (read.holds === 0) read.image = readOwnFormatImage(input.texture);
  read.holds += 1;
  const release = () => {
    read.holds -= 1;
    if (read.holds === 0) read.image = undefined;
  };
  return { image: read.image, release };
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

function topRowFirst<Image extends OwnFormatImage>(image: Image): Image {
  return { ...image, data: reversedRows(image.data, image.width, image.height) };
}

/**
 * Whether `readImagePixels` gives `texture` as RGBA8 bytes: its own bytes, or half floats it clamps
 * to bytes. A float or a one- or two-channel array would copy into the atlas with the wrong stride.
 */
function readsAsBytes({ format, type }: THREE.Texture): boolean {
  return format === THREE.RGBAFormat && (type === THREE.UnsignedByteType || type === THREE.HalfFloatType);
}

/**
 * The textures of `textures` whose pixels can be read, each with its image, in the order given.
 * @notPerFrame an atlas reads its textures once for each repack
 */
export function readableTextures(
  textures: readonly THREE.Texture[]
): { texture: THREE.Texture; source: THREE.Texture; image: GodotImage }[] {
  return textures.flatMap((texture) => {
    const source = texture instanceof AnimatedTextureProxy ? (texture.pixelsForAtlas ?? texture) : texture;
    const image = isLiveTarget(source) ? readLiveTargetImage(source) : godotImage(source);
    return image ? [{ texture, source, image }] : [];
  });
}
