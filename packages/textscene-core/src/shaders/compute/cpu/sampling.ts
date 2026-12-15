import type { BoundImage } from './images.js';
import type { Value } from './lanes.js';

/** A texel index wrapped into `[0, size)` by the sampler's repeat mode (Vulkan 1.3, 16.9.1). */
function wrapped(index: number, size: number, repeat: BoundImage['sampler']['repeat']): number {
  if (repeat === 'repeat') return ((index % size) + size) % size;
  if (repeat === 'mirror') {
    const period = 2 * size;
    const folded = ((index % period) + period) % period;
    return folded < size ? folded : period - 1 - folded;
  }
  return Math.min(Math.max(index, 0), size - 1);
}

/** Where a read lands: each axis in texels, with the layer an array texture's last lane picks. */
interface Footprint {
  readonly texels: readonly number[];
  readonly axes: number;
  readonly layer: number;
}

/** The read's place in texels, its constant `offset` added (Vulkan 1.3, 16.6.2 and 16.7). */
function footprint(
  image: BoundImage,
  coordinate: Value,
  isLayered: boolean,
  offset: readonly number[]
): Footprint {
  const all = Array.isArray(coordinate) ? (coordinate as number[]) : [coordinate as number];
  // An array texture's last lane picks a layer, unnormalised and rounded (Vulkan 1.3, 16.6.2).
  const layer = isLayered ? Math.min(Math.max(Math.round(all.at(-1)!), 0), image.depth - 1) : 0;
  const lanes = isLayered ? all.slice(0, -1) : all;
  const sizes = [image.width, image.height, image.depth];
  const axes = Math.min(lanes.length, 3);
  const texels = sizes.map((size, axis) => (axis < axes ? lanes[axis]! * size + (offset[axis] ?? 0) : 0));
  return { texels, axes, layer };
}

const NO_OFFSET: readonly number[] = [];

/** A read of mip 0; devices weigh linear filtering with as few as 8 bits, so last bits can differ. */
export function sampled(
  image: BoundImage,
  coordinate: Value,
  isLayered: boolean,
  offset = NO_OFFSET
): number[] {
  if (image.width === 0) return [0, 0, 0, 0];
  const { texels, axes, layer } = footprint(image, coordinate, isLayered, offset);
  const sizes = [image.width, image.height, image.depth];
  const { filter, repeat } = image.sampler;
  if (filter === 'nearest') {
    const texel = sizes.map((size, axis) =>
      axis < axes ? wrapped(Math.floor(texels[axis]!), size, repeat) : layer
    );
    return image.load(texel[0]!, texel[1]!, texel[2]!);
  }
  const starts = texels.map((texel, axis) => (axis < axes ? texel - 0.5 : 0));
  const out = [0, 0, 0, 0];
  for (let corner = 0; corner < 1 << axes; corner++) {
    let weight = 1;
    const texel = starts.map((start, axis) => {
      if (axis >= axes) return layer;
      const base = Math.floor(start);
      const fraction = start - base;
      const isHigh = (corner >> axis) & 1;
      weight *= isHigh ? fraction : 1 - fraction;
      return wrapped(base + isHigh, sizes[axis]!, repeat);
    });
    const channels = image.load(texel[0]!, texel[1]!, texel[2]!);
    channels.forEach((channel, index) => (out[index]! += channel * weight));
  }
  return out;
}

/** `component` of the four texels a linear read weighs, in `textureGather`'s order (Vulkan 1.3, 16.8). */
export function gathered(
  image: BoundImage,
  coordinate: Value,
  isLayered: boolean,
  component: number
): number[] {
  if (image.width === 0) return [0, 0, 0, 0];
  const { texels, layer } = footprint(image, coordinate, isLayered, NO_OFFSET);
  const { repeat } = image.sampler;
  const [i0, j0] = [Math.floor(texels[0]! - 0.5), Math.floor(texels[1]! - 0.5)];
  const at = (i: number, j: number) =>
    image.load(wrapped(i, image.width, repeat), wrapped(j, image.height, repeat), layer)[component]!;
  return [at(i0, j0 + 1), at(i0 + 1, j0 + 1), at(i0 + 1, j0), at(i0, j0)];
}
