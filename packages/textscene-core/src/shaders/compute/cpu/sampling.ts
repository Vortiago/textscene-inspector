import { CUBE_FACES, type BoundImage } from './images.js';
import type { Value } from './lanes.js';

type Repeat = BoundImage['sampler']['repeat'];

/** A texel index wrapped into `[0, size)` by the sampler's repeat mode (Vulkan 1.3, 16.9.1). */
function wrapped(index: number, size: number, repeat: Repeat): number {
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

/** The layer an array texture's last lane picks, unnormalised and rounded (Vulkan 1.3, 16.6.2). */
const layerOf = (image: BoundImage, lanes: readonly number[], isLayered: boolean): number =>
  isLayered ? Math.min(Math.max(Math.round(lanes.at(-1)!), 0), image.depth - 1) : 0;

/** How many axes of the image a read's coordinate names: a layer is not one. */
const axesOf = (lanes: readonly number[], isLayered: boolean): number =>
  Math.min(isLayered ? lanes.length - 1 : lanes.length, 3);

/** The place on its face and the face's layer that a cube read's direction picks, rewritten by each read. */
const FACE_COORDINATE: number[] = [0, 0, 0];

/** Writes a face coordinate's lanes: `sc` and `tc` over the major axis's `major`, and the layer. */
function setFace(sc: number, tc: number, major: number, layer: number): number[] {
  FACE_COORDINATE[0] = 0.5 * (sc / major) + 0.5;
  FACE_COORDINATE[1] = 0.5 * (tc / major) + 0.5;
  FACE_COORDINATE[2] = layer;
  return FACE_COORDINATE;
}

/** The major axis picks the face, +X to -Z (Vulkan 1.3, 16.5.4); a cube array's last lane picks the cube. */
function faceCoordinate(image: BoundImage, coordinate: Value, isArrayed: boolean): number[] {
  const lanes = coordinate as number[];
  const x = lanes[0]!;
  const y = lanes[1]!;
  const z = lanes[2]!;
  const cubes = image.depth / CUBE_FACES;
  const first = isArrayed ? Math.min(Math.max(Math.round(lanes[3]!), 0), cubes - 1) * CUBE_FACES : 0;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  if (ax >= ay && ax >= az) return x >= 0 ? setFace(-z, -y, ax, first) : setFace(z, -y, ax, first + 1);
  if (ay >= az) return y >= 0 ? setFace(x, z, ay, first + 2) : setFace(x, -z, ay, first + 3);
  return z >= 0 ? setFace(x, -y, az, first + 4) : setFace(-x, -y, az, first + 5);
}

/** A read of mip 0; devices weigh linear filtering with as few as 8 bits, so last bits can differ. */
export function sampled(
  image: BoundImage,
  coordinate: Value,
  isLayered: boolean,
  offset = NO_OFFSET
): number[] {
  return filtered(image, lanesOf(coordinate), isLayered, offset, image.sampler.repeat);
}

/** A cube read clamps at its face's edge, where Vulkan filters across to the next face. */
export function sampledCube(image: BoundImage, direction: Value, isArrayed: boolean): number[] {
  return filtered(image, faceCoordinate(image, direction, isArrayed), true, NO_OFFSET, 'clamp');
}

function filtered(
  image: BoundImage,
  lanes: readonly number[],
  isLayered: boolean,
  offset: readonly number[],
  repeat: Repeat
): number[] {
  if (image.width === 0) return [0, 0, 0, 0];
  const layer = layerOf(image, lanes, isLayered);
  const axes = axesOf(lanes, isLayered);
  const { width, height, depth } = image;
  const { filter } = image.sampler;
  // The read's place in texels, its constant `offset` added (Vulkan 1.3, 16.6.2 and 16.7).
  const texelX = axes > 0 ? lanes[0]! * width + (offset[0] ?? 0) : 0;
  const texelY = axes > 1 ? lanes[1]! * height + (offset[1] ?? 0) : 0;
  const texelZ = axes > 2 ? lanes[2]! * depth + (offset[2] ?? 0) : 0;
  if (filter === 'nearest')
    return image.load(
      axes > 0 ? wrapped(Math.floor(texelX), width, repeat) : layer,
      axes > 1 ? wrapped(Math.floor(texelY), height, repeat) : layer,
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
    let [x, y, z] = [layer, layer, layer];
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
  return gatheredFrom(image, lanesOf(coordinate), isLayered, component, image.sampler.repeat);
}

/** A cube gather clamps at its face's edge, as `sampledCube` does. */
export function gatheredCube(
  image: BoundImage,
  direction: Value,
  isArrayed: boolean,
  component: number
): number[] {
  return gatheredFrom(image, faceCoordinate(image, direction, isArrayed), true, component, 'clamp');
}

function gatheredFrom(
  image: BoundImage,
  lanes: readonly number[],
  isLayered: boolean,
  component: number,
  repeat: Repeat
): number[] {
  if (image.width === 0) return [0, 0, 0, 0];
  const layer = layerOf(image, lanes, isLayered);
  const i0 = Math.floor(lanes[0]! * image.width - 0.5);
  const j0 = Math.floor(lanes[1]! * image.height - 0.5);
  const at = (i: number, j: number) => {
    image.loadInto(wrapped(i, image.width, repeat), wrapped(j, image.height, repeat), layer, TEXEL, 0);
    return TEXEL[component]!;
  };
  return [at(i0, j0 + 1), at(i0 + 1, j0 + 1), at(i0 + 1, j0), at(i0, j0)];
}
