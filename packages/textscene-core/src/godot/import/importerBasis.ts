/**
 * The single-precision `Basis` arithmetic of Godot's glTF scene import: the basis `GLTFNode`
 * builds for a node, and the per-axis scale `ImporterMesh::lightmap_unwrap_cached` takes of a
 * mesh node's transform chain (`importer_mesh.cpp:1051-1053`). Each step rounds to float32 in
 * Godot's operation order, since the unwrap cache is keyed on the bits of what follows.
 */

import { transform3DOf, type Transform3D } from '../math/transform3d.js';
import { storedReal as f } from '../math/real.js';
import { normalizedVector3, vector3Length, type Vector3 } from '../math/vector.js';
import {
  basisColumn,
  basisDiagonal,
  basisFrom,
  basisFromQuaternion,
  basisInvert,
  basisMultiply,
  basisOrthonormalized,
  IDENTITY_BASIS,
  type BasisComponents,
  type Triple,
} from '../math/basis.js';
import { jsonValueAsVariant } from '../variant/jsonVariant.js';
import { arrayElements, toFloat } from '../variant/variantCast.js';

/** The transform fields of a glTF node, each as the JSON holds it. */
export interface GltfNodeTransform {
  matrix?: unknown;
  translation?: unknown;
  rotation?: unknown;
  scale?: unknown;
}

const ZERO_VECTOR = [0, 0, 0];
const IDENTITY_ROTATION = [0, 0, 0, 1];
const IDENTITY_MATRIX = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// gltf_document.cpp:324-354
/** The floats of a JSON array, or `refused` for an array of another length and for any other value. */
function floatsOr(value: unknown, refused: readonly number[]): readonly number[] {
  const elements = arrayElements(jsonValueAsVariant(value));
  return elements.length === refused.length ? elements.map((element) => f(toFloat(element))) : refused;
}

/**
 * The node's basis as `_parse_nodes` sets it (`gltf_document.cpp:586-597`): a matrix by columns
 * (`:344-354`), else `set_rotation` then `set_scale` (`gltf_node.cpp:160-170`) on the identity.
 */
export function gltfNodeBasis(node: GltfNodeTransform): BasisComponents {
  if (node.matrix !== undefined) return basisFromColumns(floatsOr(node.matrix, IDENTITY_MATRIX));
  let basis = IDENTITY_BASIS;
  // `set_quaternion_scale(q, get_scale())`, and the identity's scale is exactly one.
  if (node.rotation !== undefined) basis = basisMultiply(quaternionBasis(node.rotation), IDENTITY_BASIS);
  if (node.scale !== undefined) basis = basisMultiply(basisOrthonormalized(basis), scaleBasis(node.scale));
  return basis;
}

// gltf_document.cpp:586-599
export function gltfNodeTransform(node: GltfNodeTransform): Transform3D {
  return transform3DOf(gltfNodeBasis(node), nodeOrigin(node));
}

function nodeOrigin({ matrix, translation }: GltfNodeTransform): Vector3 {
  const [x, y, z] =
    matrix === undefined ? floatsOr(translation, ZERO_VECTOR) : floatsOr(matrix, IDENTITY_MATRIX).slice(12);
  return { x: x!, y: y!, z: z! };
}

/** `Basis::scale` (`basis.cpp:234-238`), which multiplies row `i` by `rowScales[i]`. */
export function rowScaledBasis(basis: BasisComponents, rowScales: readonly number[]): BasisComponents {
  return basisFrom((i) => f(basis[i]! * f(rowScales[Math.floor(i / 3)]!)));
}

/**
 * The column lengths of `xf = n.transform * xf` over `chain`, mesh node first and root last
 * (`resource_importer_scene.cpp:2683-2689`).
 */
export function transformChainScale(chain: readonly BasisComponents[]): Triple {
  const basis = chain.reduce<BasisComponents>((xf, node) => basisMultiply(node, xf), IDENTITY_BASIS);
  return [0, 1, 2].map((axis) => vector3Length(...basisColumn(basis, axis))) as Triple;
}

/**
 * Where `lightmap_unwrap_cached` puts the vertices and normals, as flat `xyz` arrays it rewrites in
 * place: the transform keeps only `scale` (`importer_mesh.cpp:1051-1056`), and a normal goes
 * through its inverse transpose, normalised (`:1058`, `:1081-1093`).
 */
export function unwrapSpace(scale: readonly number[]): {
  transformPositions: (xyz: Float32Array) => void;
  transformNormals: (xyz: Float32Array) => void;
} {
  const basis = rowScaledBasis(IDENTITY_BASIS, scale);
  const normalBasis = transposed(basisInvert(basis));
  return {
    transformPositions: (xyz) => {
      for (let i = 0; i < xyz.length; i += 3) {
        // `Transform3D::xform` (`transform_3d.h:177-182`) adds the origin, which is zero, so a `-0` leaves as `+0`.
        xyz.set(
          xform(basis, xyz, i).map((component) => component + 0),
          i
        );
      }
    },
    transformNormals: (xyz) => {
      for (let i = 0; i < xyz.length; i += 3) xyz.set(normalizedVector3(...xform(normalBasis, xyz, i)), i);
    },
  };
}

/** `Basis::xform` (`basis.h:336-341`) of the vector at `xyz[at]`: each row dotted with it. */
function xform(basis: BasisComponents, xyz: Float32Array, at: number): Triple {
  const v: Triple = [xyz[at]!, xyz[at + 1]!, xyz[at + 2]!];
  return [rowDot(basis, 0, v), rowDot(basis, 1, v), rowDot(basis, 2, v)];
}

function rowDot(basis: BasisComponents, row: number, v: Triple): number {
  return f(f(f(basis[3 * row]! * v[0]) + f(basis[3 * row + 1]! * v[1])) + f(basis[3 * row + 2]! * v[2]));
}

function transposed(basis: BasisComponents): BasisComponents {
  return basisFrom((i) => basis[3 * (i % 3) + Math.floor(i / 3)]!);
}

function basisFromColumns(matrix: readonly number[]): BasisComponents {
  const at = (i: number): number => matrix[i]!;
  return [at(0), at(4), at(8), at(1), at(5), at(9), at(2), at(6), at(10)];
}

function quaternionBasis(rotation: unknown): BasisComponents {
  const [x, y, z, w] = floatsOr(rotation, IDENTITY_ROTATION);
  return basisFromQuaternion({ x: x!, y: y!, z: z!, w: w! });
}

function scaleBasis(scale: unknown): BasisComponents {
  const [x, y, z] = floatsOr(scale, ZERO_VECTOR);
  return basisDiagonal(x!, y!, z!);
}
