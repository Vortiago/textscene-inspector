import type { Transform3D } from '../math/transform3d.js';

/** The default vertex buffers of a missing array (`mesh_storage.cpp:86-157`). */
export const MESH_DEFAULT_COLOR = [1, 1, 1, 1] as const;
export const MESH_DEFAULT_UV = [0, 0] as const;

/** The two rows of a `TRANSFORM_2D` instance (`mesh_storage.cpp:1927-1934`). */
export const MULTIMESH_TRANSFORM_2D_FLOATS = 8;

/** The bind of a missing bone is zeros, which collapse its vertices (`mesh_storage.cpp:2358`). */
export const MESH_MISSING_BONE_BIND_MATRIX: Transform3D = {
  basis_x: { x: 0, y: 0, z: 0 },
  basis_y: { x: 0, y: 0, z: 0 },
  basis_z: { x: 0, y: 0, z: 0 },
  origin: { x: 0, y: 0, z: 0 },
};
