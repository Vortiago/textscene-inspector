import { SKY_GGX_SAMPLES_DEFAULT } from './skyReflection';

/** Four times the project setting, as a cube has no layer array to spread over (cubemap_filter.cpp:47). */
export const COMPATIBILITY_GGX_SAMPLES = 4 * SKY_GGX_SAMPLES_DEFAULT;

/** Godot's required mipmaps of a cube `size` wide, less one (rasterizer_scene_gles3.cpp:622). */
export function radianceCubeMipmaps(size: number): number {
  return Math.log2(size) - 1;
}

/** One filter draw's samples: `vec4(direction, mip)` each, as `sample_directions_mip` reads them. */
export interface CubemapFilterSamples {
  readonly directions: Float32Array;
  /** The samples above the horizon, `sample_count`. */
  readonly count: number;
  /** The samples the filter drew before it dropped those below the horizon. */
  readonly drawn: number;
  /** The sum of each kept sample's cosine, which the filter divides by. */
  readonly weight: number;
}

/** The samples of radiance mip `layer` above 0 (cubemap_filter.cpp:151-195). */
export function cubemapFilterSamples(layer: number, mipmaps: number, size: number): CubemapFilterSamples {
  const sampleCounts = [
    1,
    COMPATIBILITY_GGX_SAMPLES / 16,
    COMPATIBILITY_GGX_SAMPLES / 8,
    COMPATIBILITY_GGX_SAMPLES / 4,
    COMPATIBILITY_GGX_SAMPLES,
  ];
  const drawn = sampleCounts[Math.min(4, layer)]!;
  const roughness = (layer / (mipmaps - 1)) ** 2;
  const roughness4 = roughness ** 4;
  const layerSize = size >> layer;
  const solidAngleTexel = (4 * Math.PI) / (6 * layerSize * layerSize);
  const directions = new Float32Array(4 * drawn);
  let count = 0;
  let weight = 0;
  for (let sample = 0; sample < drawn; sample++) {
    const half = importanceSampleGgx(sample / drawn, radicalInverse(sample), roughness4);
    const light = { x: 2 * half.z * half.x, y: 2 * half.z * half.y, z: 2 * half.z * half.z - 1 };
    if (light.z <= 0) continue;
    const pdf = (distributionGgx(half.z, roughness4) * half.z) / (4 * half.z) + 0.0001;
    const solidAngleSample = 1 / (drawn * pdf + 0.0001);
    const mip = Math.max(0.5 * Math.log2(solidAngleSample / solidAngleTexel) + Math.max(1, layer - 3), 1);
    directions.set([light.x, light.y, light.z, mip], count * 4);
    weight += light.z;
    count++;
  }
  return { directions, count, drawn, weight };
}

function importanceSampleGgx(phiShare: number, cosineShare: number, roughness4: number) {
  const phi = 2 * Math.PI * phiShare;
  const cosTheta = Math.sqrt((1 - cosineShare) / (1 + (roughness4 - 1) * cosineShare));
  const sinTheta = Math.sqrt(1 - cosTheta * cosTheta);
  return { x: sinTheta * Math.cos(phi), y: sinTheta * Math.sin(phi), z: cosTheta };
}

function distributionGgx(cosine: number, roughness4: number): number {
  const denominator = cosine * cosine * (roughness4 - 1) + 1;
  return roughness4 / (Math.PI * denominator * denominator);
}

/** `radical_inverse_vdC` (`cubemap_filter.cpp:115-123`): the bits of `index` reversed, over 2^32. */
function radicalInverse(index: number): number {
  let bits = ((index << 16) | (index >>> 16)) >>> 0;
  bits = (((bits & 0x55555555) << 1) | ((bits & 0xaaaaaaaa) >>> 1)) >>> 0;
  bits = (((bits & 0x33333333) << 2) | ((bits & 0xcccccccc) >>> 2)) >>> 0;
  bits = (((bits & 0x0f0f0f0f) << 4) | ((bits & 0xf0f0f0f0) >>> 4)) >>> 0;
  bits = (((bits & 0x00ff00ff) << 8) | ((bits & 0xff00ff00) >>> 8)) >>> 0;
  return bits * 2.3283064365386963e-10;
}

/** Godot caps the sample count at 64 (`copy_effects.cpp:1356`). */
export const MAX_GGX_SAMPLES = 64;

type Vector3Tuple = readonly [number, number, number];

/** `view_normals` and `view_up` of each face (`rasterizer_scene_gles3.cpp:965-980`). */
export const SKY_CUBEMAP_FACE_VIEWS: readonly (readonly [Vector3Tuple, Vector3Tuple])[] = [
  [
    [1, 0, 0],
    [0, -1, 0],
  ],
  [
    [-1, 0, 0],
    [0, -1, 0],
  ],
  [
    [0, 1, 0],
    [0, 0, 1],
  ],
  [
    [0, -1, 0],
    [0, 0, -1],
  ],
  [
    [0, 0, 1],
    [0, -1, 0],
  ],
  [
    [0, 0, -1],
    [0, -1, 0],
  ],
];
