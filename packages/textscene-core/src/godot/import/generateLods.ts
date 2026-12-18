import {
  SIMPLIFY_LOCK_BORDER,
  SIMPLIFY_PRUNE,
  SIMPLIFY_REGULARIZE,
  SIMPLIFY_SPARSE,
  simplifyScale,
  simplifyWithAttributes,
} from './meshoptimizer/simplifier.js';

const f = Math.fround;

/** `CMP_EPSILON` (math_defs.h:38). */
const CMP_EPSILON = 0.00001;
const CMP_EPSILON2 = CMP_EPSILON * CMP_EPSILON;

/** Only LODs within one mesh extent of error can be picked (importer_mesh.cpp:455). */
const MAX_MESH_ERROR = 1;
const MIN_TARGET_INDICES = 12;

/** A triangle surface as `ImporterMesh` holds it: Godot's winding, UV with V down. */
export interface LodSourceSurface {
  /** `xyz` per vertex. */
  readonly positions: Float32Array;
  /** `positions` in the skin's rest pose, which the simplifier reads in their place. */
  readonly posedPositions?: Float32Array;
  /** `xyz` per vertex, or undefined for a surface with no ARRAY_NORMAL. */
  readonly normals?: Float32Array;
  /** `xyzw` per vertex, or undefined for a surface with no ARRAY_TANGENT. */
  readonly tangents?: Float32Array;
  readonly uvs?: Float32Array;
  readonly uv2s?: Float32Array;
  /** `rgba` per vertex, or undefined for a surface with no ARRAY_COLOR. */
  readonly colors?: Float32Array;
  readonly indices: ArrayLike<number>;
  /** Whether it has bones or blend shapes (importer_mesh.cpp:343). */
  readonly isDeformable: boolean;
}

/** One LOD: Godot's `Surface::LOD` (importer_mesh.h:52). */
export interface GeneratedLod {
  /** Its error in the mesh's own units, which the draw picks it by. */
  readonly distance: number;
  /** Triangles in the surface's own vertex indices, in Godot's winding. */
  readonly indices: Uint32Array;
}

/** The surface's vertices welded by position for the simplifier, with averaged normals. */
interface MergedVertices {
  positions: Float32Array;
  /** Each source vertex's merged vertex. */
  remap: Int32Array;
  /** Each merged vertex's first source vertex. */
  inverseRemap: number[];
  normals: Float32Array;
}

/** Coarsest last, none without indices; `normalMergeAngle` in degrees (importer_mesh.cpp:289). */
export function generateLods(surface: LodSourceSurface, normalMergeAngle: number): GeneratedLod[] {
  const indexCount = surface.indices.length;
  if (indexCount === 0) return [];
  if (indexCount % 3 !== 0)
    throw new Error(`expected a multiple of 3 indices to generate LODs, got ${indexCount}`);

  const normals = surface.normals ?? faceNormals(surface);
  const merged = mergeVertices(surface, normals, normalMergeAngle);
  const scale = simplifyScale(merged.positions);
  const { attributes, weights } = mergedAttributes(surface, merged);
  const mergedIndices = Uint32Array.from(surface.indices, (index) => merged.remap[index]!);
  return simplifyInHalves(mergedIndices, merged, attributes, weights, surface.isDeformable, scale);
}

/** Indexed by corner but read by vertex, as importer_mesh.cpp:328-341 does without normals. */
function faceNormals({ positions, indices }: LodSourceSurface): Float32Array {
  const normals = new Float32Array(indices.length * 3);
  const corner = (at: number, lane: number) => positions[indices[at]! * 3 + lane]!;
  for (let j = 0; j < indices.length; j += 3) {
    const v0v2 = [0, 1, 2].map((lane) => f(corner(j, lane) - corner(j + 2, lane)));
    const v0v1 = [0, 1, 2].map((lane) => f(corner(j, lane) - corner(j + 1, lane)));
    const n = [
      f(f(v0v2[1]! * v0v1[2]!) - f(v0v2[2]! * v0v1[1]!)),
      f(f(v0v2[2]! * v0v1[0]!) - f(v0v2[0]! * v0v1[2]!)),
      f(f(v0v2[0]! * v0v1[1]!) - f(v0v2[1]! * v0v1[0]!)),
    ];
    normalized(n);
    for (let k = 0; k < 3; k++) normals.set(n, (j + k) * 3);
  }
  return normals;
}

/** `Vector3::normalize` (vector3.cpp:46): unchanged when the length is zero. */
function normalized(v: number[]): void {
  const lengthsq = f(f(f(v[0]! * v[0]!) + f(v[1]! * v[1]!)) + f(v[2]! * v[2]!));
  if (lengthsq === 0) return;
  const length = f(Math.sqrt(lengthsq));
  for (let lane = 0; lane < 3; lane++) v[lane] = f(v[lane]! / length);
}

/** Welds vertices at one position with close UVs, normals, tangent sign, colour (importer_mesh.cpp:356). */
function mergeVertices(
  surface: LodSourceSurface,
  normals: Float32Array,
  normalMergeAngle: number
): MergedVertices {
  const { uvs, uv2s, tangents, colors } = surface;
  const positions = surface.posedPositions ?? surface.positions;
  const vertexCount = positions.length / 3;
  const threshold = f(Math.cos(f(f(normalMergeAngle) * f(f(Math.PI) / 180))));
  const byPosition = new Map<string, { merged: number; source: number }[]>();
  const remap = new Int32Array(vertexCount);
  const inverseRemap: number[] = [];
  const mergedNormals: number[] = [];
  const counts: number[] = [];

  const isClose = (j: number, other: number) =>
    (!uvs || distanceSquared(uvs, j, other) < CMP_EPSILON2) &&
    (!uv2s || distanceSquared(uv2s, j, other) < CMP_EPSILON2) &&
    (!tangents || tangents[j * 4 + 3]! < 0 === tangents[other * 4 + 3]! < 0) &&
    dot(normals, other, normals, j) > threshold &&
    (!colors || isColorClose(colors, j, other));

  for (let j = 0; j < vertexCount; j++) {
    const key = `${positions[j * 3]},${positions[j * 3 + 1]},${positions[j * 3 + 2]}`;
    const close = byPosition.get(key) ?? [];
    byPosition.set(key, close);
    const match = close.find(({ source }) => isClose(j, source));
    if (match) {
      remap[j] = match.merged;
      // Godot adds the matched vertex's own normal, not this one's (importer_mesh.cpp:381).
      for (let lane = 0; lane < 3; lane++)
        mergedNormals[match.merged * 3 + lane] = f(
          mergedNormals[match.merged * 3 + lane]! + normals[match.source * 3 + lane]!
        );
      counts[match.merged]!++;
      continue;
    }
    const merged = inverseRemap.length;
    close.push({ merged, source: j });
    inverseRemap.push(j);
    remap[j] = merged;
    mergedNormals.push(normals[j * 3]!, normals[j * 3 + 1]!, normals[j * 3 + 2]!);
    counts.push(1);
  }

  const mergedPositions = new Float32Array(inverseRemap.length * 3);
  inverseRemap.forEach((source, merged) =>
    mergedPositions.set(positions.subarray(source * 3, source * 3 + 3), merged * 3)
  );
  const averaged = Float32Array.from(mergedNormals, (lane, at) => f(lane / counts[Math.floor(at / 3)]!));
  return { positions: mergedPositions, remap, inverseRemap, normals: averaged };
}

function distanceSquared(values: Float32Array, a: number, b: number): number {
  const dx = f(values[a * 2]! - values[b * 2]!);
  const dy = f(values[a * 2 + 1]! - values[b * 2 + 1]!);
  return f(f(dx * dx) + f(dy * dy));
}

function dot(a: Float32Array, ai: number, b: Float32Array, bi: number): number {
  return f(
    f(f(a[ai * 3]! * b[bi * 3]!) + f(a[ai * 3 + 1]! * b[bi * 3 + 1]!)) + f(a[ai * 3 + 2]! * b[bi * 3 + 2]!)
  );
}

/** `Color::is_equal_approx` (color.cpp:451), channel by channel. */
function isColorClose(colors: Float32Array, a: number, b: number): boolean {
  for (let lane = 0; lane < 4; lane++) {
    const [left, right] = [colors[a * 4 + lane]!, colors[b * 4 + lane]!];
    if (left === right) continue;
    const tolerance = Math.max(f(f(CMP_EPSILON) * Math.abs(left)), f(CMP_EPSILON));
    if (!(f(Math.abs(f(left - right))) < tolerance)) return false;
  }
  return true;
}

/** Colour weighs in only when the surface has one (importer_mesh.cpp:428-450). */
function mergedAttributes(surface: LodSourceSurface, merged: MergedVertices) {
  const weights = [1, 1, 1, ...(surface.colors ? [1, 1, 1] : [0, 0, 0])];
  const attributes = new Float32Array(merged.inverseRemap.length * weights.length);
  merged.inverseRemap.forEach((source, j) => {
    attributes.set(merged.normals.subarray(j * 3, j * 3 + 3), j * weights.length);
    if (surface.colors)
      attributes.set(surface.colors.subarray(source * 4, source * 4 + 3), j * weights.length + 3);
  });
  return { attributes, weights };
}

/** The halving loop (importer_mesh.cpp:457-555). */
function simplifyInHalves(
  mergedIndices: Uint32Array,
  merged: MergedVertices,
  attributes: Float32Array,
  weights: number[],
  isDeformable: boolean,
  scale: number
): GeneratedLod[] {
  const lods: GeneratedLod[] = [];
  let current = mergedIndices;
  let currentError = 0;
  let allowsPrune = true;

  while (current.length > MIN_TARGET_INDICES * 2) {
    const target = Math.max(Math.floor(current.length / 3 / 2) * 3, MIN_TARGET_INDICES);
    const options =
      SIMPLIFY_SPARSE |
      SIMPLIFY_LOCK_BORDER |
      (allowsPrune ? SIMPLIFY_PRUNE : 0) |
      (isDeformable ? SIMPLIFY_REGULARIZE : 0);
    const step = simplifyWithAttributes(
      current,
      merged.positions,
      attributes,
      weights,
      target,
      MAX_MESH_ERROR,
      options
    );

    // A pruned result of nothing may still leave one coarser LOD without pruning.
    if (step.indices.length === 0 && allowsPrune) {
      allowsPrune = false;
      continue;
    }

    // The error grows by at least half each LOD, so a coarser LOD never switches in closer.
    currentError = Math.max(f(currentError * 1.5), step.error);
    const previousCount = current.length;
    current = step.indices;
    if (current.length === 0 || current.length >= f(previousCount * 0.75)) break;
    if (currentError > MAX_MESH_ERROR) break;

    lods.push({
      distance: f(Math.max(f(currentError * scale), CMP_EPSILON2)),
      indices: Uint32Array.from(current, (index) => merged.inverseRemap[index]!),
    });
  }
  return lods.sort((a, b) => a.distance - b.distance);
}
