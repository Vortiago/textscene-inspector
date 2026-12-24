import type { SurfaceBones, SurfaceSkinBounds } from '../godotSurface.js';
import type { GodotLod } from '../surfaceLods.js';

/**
 * One decoded mesh surface: a TRIANGLES primitive, a TRIANGLE_STRIP that `indices` already lists as
 * triangles, or POINTS or LINES or LINE_STRIP when `primitive` is set, which `indices` already
 * lists as segments.
 */
export interface ArrayMeshSurface {
  /**
   * The surface's position in the mesh's `_surfaces` array, not in this one,
   * which skips undecodable surfaces. `surface_material_override/N` names it.
   */
  surfaceIndex: number;
  /**
   * Godot Mesh.ArrayFormat bitfield (uint64, fits in a JS number ≤ 2^53): the
   * byte layout the surface was read under, which a diagnostic about a
   * mis-sized buffer quotes.
   */
  format: number;
  vertexCount: number;
  indexCount: number;
  /** Vertex positions, `vertexCount × 3` (x, y, z). A 2D-vertex surface has z = 0. */
  positions: Float32Array;
  /** Vertex colours as the stored RGBA8 bytes, `vertexCount × 4`, or undefined when the surface has no ARRAY_COLOR. */
  colors?: Uint8Array;
  /** UV1, `vertexCount × 2`, or undefined when the surface has no TEX_UV. */
  uvs?: Float32Array;
  /** UV2, `vertexCount × 2`, or undefined when the surface has no TEX_UV2. */
  uv2s?: Float32Array;
  /** Per-vertex normals `vertexCount × 3`, or undefined when the surface has none. */
  normals?: Float32Array;
  /** Per-vertex tangents `vertexCount × 4`, `w` the binormal sign, or undefined when the surface has none. */
  tangents?: Float32Array;
  /** CUSTOM0 to CUSTOM3 as the vertex stage reads them, four lanes per vertex, each undefined when absent. */
  customs?: readonly (Float32Array | undefined)[];
  /** The bones that skin each vertex, or undefined when the surface has no `skin_data`. */
  bones?: SurfaceBones;
  bounds?: SurfaceSkinBounds;
  hasBlendShapes?: boolean;
  /** What the vertex stage reads as BONE_INDICES and BONE_WEIGHTS, when it differs from `bones`. */
  vertexStageBones?: SurfaceBones;
  /**
   * Three per triangle, or one per drawn point, in one width for every surface:
   * `godotSurfacesGeometry` copies them into the width the merged mesh needs.
   */
  indices: Uint32Array;
  /** A triangle surface's stored LODs, finest first, or undefined for none. */
  lods?: readonly GodotLod[];
  /**
   * `'points'` for Godot's `PRIMITIVE_POINTS`, one point per index. `'lines'` for `PRIMITIVE_LINES` or
   * `PRIMITIVE_LINE_STRIP`, two indices per segment. Absent for a triangle surface.
   */
  primitive?: 'points' | 'lines';
  /** Godot's `PRIMITIVE_TRIANGLE_STRIP`, which `indices` lists as triangles. Absent for any other surface. */
  isTriangleStrip?: boolean;
  /** Resolved `res://` path of the surface's material, if it has one. */
  materialPath?: string;
  /**
   * For a mesh inlined in a scene: the surface's raw `"material"` reference, which
   * the renderer resolves against the scene's resources. Never set for a mesh from
   * a `.tres`, whose materials resolve to `materialPath`.
   */
  materialRef?: string;
}

export interface ArrayMeshData {
  surfaces: ArrayMeshSurface[];
}
