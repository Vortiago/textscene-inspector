import { roundEven } from '../../language/glslangCalls.js';
import { CUBE_FACES, type BoundImage } from './images.js';
import type { Value } from './lanes.js';

type Axis = readonly [number, number, number];

/** Each face's major axis and the axes its `s` and `t` run along, +X to -Z (Vulkan 1.3, 16.5.4). */
const FACE_AXES: readonly (readonly [major: Axis, s: Axis, t: Axis])[] = [
  [
    [1, 0, 0],
    [0, 0, -1],
    [0, -1, 0],
  ],
  [
    [-1, 0, 0],
    [0, 0, 1],
    [0, -1, 0],
  ],
  [
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ],
  [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, -1],
  ],
  [
    [0, 0, 1],
    [1, 0, 0],
    [0, -1, 0],
  ],
  [
    [0, 0, -1],
    [-1, 0, 0],
    [0, -1, 0],
  ],
];

/** A face and the place on it that a direction picks, rewritten by each read. */
interface FacePlace {
  face: number;
  s: number;
  t: number;
}

const PLACE: FacePlace = { face: 0, s: 0, t: 0 };

/** The major axis picks the face, X before Y before Z on a tie; `s` and `t` run from 0 to 1 across it. */
function placeOf(x: number, y: number, z: number): FacePlace {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  if (ax >= ay && ax >= az) PLACE.face = x >= 0 ? 0 : 1;
  else if (ay >= az) PLACE.face = y >= 0 ? 2 : 3;
  else PLACE.face = z >= 0 ? 4 : 5;
  const [major, sAxis, tAxis] = FACE_AXES[PLACE.face]!;
  const along = Math.abs(x * major[0] + y * major[1] + z * major[2]);
  PLACE.s = 0.5 * ((x * sAxis[0] + y * sAxis[1] + z * sAxis[2]) / along) + 0.5;
  PLACE.t = 0.5 * ((x * tAxis[0] + y * tAxis[1] + z * tAxis[2]) / along) + 0.5;
  return PLACE;
}

/** The first layer of the cube a read takes: a cube array's last lane, rounded to even and clamped. */
function firstLayerOf(image: BoundImage, lanes: readonly number[], isArrayed: boolean): number {
  if (!isArrayed) return 0;
  const cubes = image.depth / CUBE_FACES;
  return Math.min(Math.max(roundEven(lanes[3]!), 0), cubes - 1) * CUBE_FACES;
}

/** Loads texel `i`, `j` of `face`; one past an edge is the next face's, found from its centre (16.9.1). */
function loadAcrossEdge(
  image: BoundImage,
  first: number,
  face: number,
  i: number,
  j: number,
  out: number[]
): void {
  const size = image.width;
  if (i >= 0 && i < size && j >= 0 && j < size) return image.loadInto(i, j, first + face, out, 0);
  const [major, sAxis, tAxis] = FACE_AXES[face]!;
  const isPastS = i < 0 || i >= size;
  const u = isPastS ? Math.sign(i) || -1 : (2 * (i + 0.5)) / size - 1;
  const v = isPastS ? (2 * (j + 0.5)) / size - 1 : Math.sign(j) || -1;
  const inward = 1 - 1 / size;
  const at = (lane: number) => major[lane]! * inward + sAxis[lane]! * u + tAxis[lane]! * v;
  const place = placeOf(at(0), at(1), at(2));
  const x = Math.min(Math.floor(place.s * size), size - 1);
  const y = Math.min(Math.floor(place.t * size), size - 1);
  image.loadInto(x, y, first + place.face, out, 0);
}

/** The four texels a linear read weighs, in `textureGather`'s order, each four channels (16.8). */
const FOOTPRINT: number[][] = [
  [0, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
];

/** The texel offsets of the footprint, in `textureGather`'s order. */
const CORNERS: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 1],
  [1, 0],
  [0, 0],
];

/** The footprint's fractions along `s` and `t`, rewritten by each read. */
const FRACTION = { s: 0, t: 0 };

/** Fills `FOOTPRINT`; a texel past both edges is the mean of the other three, as llvmpipe takes it. */
function loadFootprint(image: BoundImage, direction: Value, isArrayed: boolean): number[][] {
  const lanes = direction as number[];
  const first = firstLayerOf(image, lanes, isArrayed);
  const { face, s, t } = placeOf(lanes[0]!, lanes[1]!, lanes[2]!);
  const size = image.width;
  const i0 = Math.floor(s * size - 0.5);
  const j0 = Math.floor(t * size - 0.5);
  FRACTION.s = s * size - 0.5 - i0;
  FRACTION.t = t * size - 0.5 - j0;
  let corner = -1;
  for (let index = 0; index < CORNERS.length; index++) {
    const i = i0 + CORNERS[index]![0];
    const j = j0 + CORNERS[index]![1];
    if ((i < 0 || i >= size) && (j < 0 || j >= size)) corner = index;
    else loadAcrossEdge(image, first, face, i, j, FOOTPRINT[index]!);
  }
  if (corner >= 0) meanOfOthers(corner);
  return FOOTPRINT;
}

function meanOfOthers(corner: number): void {
  const texel = FOOTPRINT[corner]!;
  for (let channel = 0; channel < 4; channel++) {
    let sum = 0;
    for (let index = 0; index < FOOTPRINT.length; index++)
      if (index !== corner) sum += FOOTPRINT[index]![channel]!;
    texel[channel] = sum / 3;
  }
}

/** A cube read of mip 0; a nearest read never leaves the face its direction picks. */
export function sampledCube(image: BoundImage, direction: Value, isArrayed: boolean): number[] {
  if (image.width === 0) return [0, 0, 0, 0];
  if (image.sampler.filter === 'nearest') return nearestCube(image, direction as number[], isArrayed);
  const footprint = loadFootprint(image, direction, isArrayed);
  const out = [0, 0, 0, 0];
  for (let index = 0; index < CORNERS.length; index++) {
    const [isHighS, isHighT] = CORNERS[index]!;
    const weight = (isHighS ? FRACTION.s : 1 - FRACTION.s) * (isHighT ? FRACTION.t : 1 - FRACTION.t);
    for (let channel = 0; channel < 4; channel++) out[channel]! += footprint[index]![channel]! * weight;
  }
  return out;
}

function nearestCube(image: BoundImage, lanes: readonly number[], isArrayed: boolean): number[] {
  const first = firstLayerOf(image, lanes, isArrayed);
  const { face, s, t } = placeOf(lanes[0]!, lanes[1]!, lanes[2]!);
  const size = image.width;
  const x = Math.min(Math.max(Math.floor(s * size), 0), size - 1);
  const y = Math.min(Math.max(Math.floor(t * size), 0), size - 1);
  return image.load(x, y, first + face);
}

/** `component` of the four texels a linear cube read weighs, across an edge as `sampledCube` reads them. */
export function gatheredCube(
  image: BoundImage,
  direction: Value,
  isArrayed: boolean,
  component: number
): number[] {
  if (image.width === 0) return [0, 0, 0, 0];
  return loadFootprint(image, direction, isArrayed).map((texel) => texel[component]!);
}
