import { opaqueTypeInfo } from '../language/types.js';
import type { ComputeBinding, ComputeImage } from './dispatchTypes.js';

/** `image` as Godot sizes a `type` texture: 1D has one row, 2D one layer (rendering_device.cpp:949). */
function godotExtent(image: ComputeImage, type: string): ComputeImage {
  const info = opaqueTypeInfo(type);
  if (!info) return image;
  const height = info.texture === '1D' ? 1 : image.height;
  const hasLayers = info.isArrayed || info.texture === 'Cube' || info.texture === '3D';
  const depth = hasLayers ? (image.depth ?? 1) : 1;
  if (height === image.height && depth === (image.depth ?? 1)) return image;
  return { ...image, height, depth };
}

/** `binding` with each image sized as Godot sizes a texture of the declared `type`. */
export function withGodotExtent(binding: ComputeBinding, type: string | undefined): ComputeBinding {
  if (type === undefined) return binding;
  if (binding.image) return { ...binding, image: godotExtent(binding.image, type) };
  if (binding.images) return { ...binding, images: binding.images.map((image) => godotExtent(image, type)) };
  return binding;
}
