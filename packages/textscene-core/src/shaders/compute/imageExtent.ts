import { opaqueTypeInfo } from '../language/types.js';
import { isObject } from './canonicalDispatch.js';
import type { ComputeBinding, ComputeImage } from './dispatchTypes.js';

/** `image` as Godot sizes a `type` texture: 1D has one row, 2D one layer (rendering_device.cpp:949). */
function godotExtent(image: ComputeImage, type: string): ComputeImage {
  const info = opaqueTypeInfo(type);
  if (!info || !isObject(image)) return image;
  const height = info.texture === '1D' ? 1 : image.height;
  const hasLayers = info.isArrayed || info.texture === 'Cube' || info.texture === '3D';
  const depth = hasLayers ? (image.depth ?? 1) : 1;
  if (height === image.height && depth === (image.depth ?? 1)) return image;
  return { ...image, height, depth };
}

/** The declared type of a slot, and its element count for an array of images or textures. */
export interface SlotType {
  readonly type?: string;
  readonly count?: number;
}

/** `binding` with each image sized as Godot sizes the slot's type; a wrong count stays as given. */
export function withGodotExtent(binding: ComputeBinding, slot: SlotType | undefined): ComputeBinding {
  const { type, count } = slot ?? {};
  if (type === undefined) return binding;
  if (binding.image) return { ...binding, image: godotExtent(binding.image, type) };
  const { images } = binding;
  if (Array.isArray(images) && images.length === count)
    return { ...binding, images: images.map((image) => godotExtent(image, type)) };
  return binding;
}
