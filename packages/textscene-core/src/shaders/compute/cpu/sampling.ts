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

/**
 * A filtered read of the first mip level at normalised `coordinate`. Devices weigh linear filtering
 * with 8 fractional bits at the least, so a linear read can differ from a device in its last bits.
 */
export function sampled(image: BoundImage, coordinate: Value, isLayered: boolean): number[] {
  const all = Array.isArray(coordinate) ? (coordinate as number[]) : [coordinate as number];
  // An array texture's last lane picks a layer, unnormalised and rounded (Vulkan 1.3, 16.6.2).
  const layer = isLayered ? Math.min(Math.max(Math.round(all.at(-1)!), 0), image.depth - 1) : 0;
  const lanes = isLayered ? all.slice(0, -1) : all;
  const sizes = [image.width, image.height, image.depth];
  const axes = Math.min(lanes.length, 3);
  const { filter, repeat } = image.sampler;
  if (filter === 'nearest') {
    const texel = sizes.map((size, axis) =>
      axis < axes ? wrapped(Math.floor(lanes[axis]! * size), size, repeat) : layer
    );
    return image.load(texel[0]!, texel[1]!, texel[2]!);
  }
  const starts = sizes.map((size, axis) => (axis < axes ? lanes[axis]! * size - 0.5 : 0));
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
