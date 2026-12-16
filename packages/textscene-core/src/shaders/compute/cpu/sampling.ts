import { roundEven } from '../../language/glslangCalls.js';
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

const NO_OFFSET: readonly number[] = [];

/** The channels of the texel a read is loading, which `loadInto` fills in place of a new array. */
const TEXEL: number[] = [0, 0, 0, 0];

const lanesOf = (coordinate: Value): readonly number[] =>
  Array.isArray(coordinate) ? (coordinate as number[]) : [coordinate as number];

/** The layer an array texture's last lane picks, unnormalised and rounded to even (Vulkan 1.3, 16.6.2). */
const layerOf = (image: BoundImage, lanes: readonly number[], isLayered: boolean): number =>
  isLayered ? Math.min(Math.max(roundEven(lanes.at(-1)!), 0), image.depth - 1) : 0;

/** How many axes of the image a read's coordinate names: a layer is not one. */
const axesOf = (lanes: readonly number[], isLayered: boolean): number =>
  Math.min(isLayered ? lanes.length - 1 : lanes.length, 3);

/** A read of mip 0; devices weigh linear filtering with as few as 8 bits, so last bits can differ. */
export function sampled(
  image: BoundImage,
  coordinate: Value,
  isLayered: boolean,
  offset = NO_OFFSET
): number[] {
  if (image.width === 0) return [0, 0, 0, 0];
  const lanes = lanesOf(coordinate);
  const layer = layerOf(image, lanes, isLayered);
  const axes = axesOf(lanes, isLayered);
  const { width, height, depth } = image;
  const { filter, repeat } = image.sampler;
  // The read's place in texels, its constant `offset` added (Vulkan 1.3, 16.6.2 and 16.7).
  const texelX = axes > 0 ? lanes[0]! * width + (offset[0] ?? 0) : 0;
  const texelY = axes > 1 ? lanes[1]! * height + (offset[1] ?? 0) : 0;
  const texelZ = axes > 2 ? lanes[2]! * depth + (offset[2] ?? 0) : 0;
  if (filter === 'nearest')
    return image.load(
      axes > 0 ? wrapped(Math.floor(texelX), width, repeat) : 0,
      axes > 1 ? wrapped(Math.floor(texelY), height, repeat) : 0,
      axes > 2 ? wrapped(Math.floor(texelZ), depth, repeat) : layer
    );
  const baseX = Math.floor(texelX - 0.5);
  const baseY = Math.floor(texelY - 0.5);
  const baseZ = Math.floor(texelZ - 0.5);
  const fractionX = texelX - 0.5 - baseX;
  const fractionY = texelY - 0.5 - baseY;
  const fractionZ = texelZ - 0.5 - baseZ;
  const out = [0, 0, 0, 0];
  for (let corner = 0; corner < 1 << axes; corner++) {
    let weight = 1;
    // A layer is a depth slice, so an axis the read does not name stays at 0.
    let [x, y, z] = [0, 0, layer];
    if (axes > 0) {
      const isHigh = corner & 1;
      weight *= isHigh ? fractionX : 1 - fractionX;
      x = wrapped(baseX + isHigh, width, repeat);
    }
    if (axes > 1) {
      const isHigh = (corner >> 1) & 1;
      weight *= isHigh ? fractionY : 1 - fractionY;
      y = wrapped(baseY + isHigh, height, repeat);
    }
    if (axes > 2) {
      const isHigh = (corner >> 2) & 1;
      weight *= isHigh ? fractionZ : 1 - fractionZ;
      z = wrapped(baseZ + isHigh, depth, repeat);
    }
    image.loadInto(x, y, z, TEXEL, 0);
    for (let channel = 0; channel < 4; channel++) out[channel]! += TEXEL[channel]! * weight;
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
  const lanes = lanesOf(coordinate);
  const layer = layerOf(image, lanes, isLayered);
  const { repeat } = image.sampler;
  const i0 = Math.floor(lanes[0]! * image.width - 0.5);
  const j0 = Math.floor(lanes[1]! * image.height - 0.5);
  const at = (i: number, j: number) => {
    image.loadInto(wrapped(i, image.width, repeat), wrapped(j, image.height, repeat), layer, TEXEL, 0);
    return TEXEL[component]!;
  };
  return [at(i0, j0 + 1), at(i0 + 1, j0 + 1), at(i0 + 1, j0), at(i0, j0)];
}
