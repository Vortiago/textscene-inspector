/**
 * Godot mesh surfaces as one THREE.BufferGeometry, with a draw group per surface so a mesh can
 * attach a material to each. Every mesh source in Godot's arrays goes through here, so the one
 * conversion to three's winding and V lives in one place.
 */

import * as THREE from 'three';
import type { Aabb } from '../../godot/math/aabb.js';
import { bottomUpV } from '../../godot/math/uv.js';
import {
  ARRAY_CUSTOM_COUNT,
  CUSTOM_ARRAY_LANES,
  MESH_DEFAULT_NORMAL_Z,
} from '../../godot/rendering/meshArrayFormat.js';
import { UV2_ATTRIBUTE } from './uv2.js';
import { appendSurfaceLods, type GodotLod } from './surfaceLods.js';
import type { NormalFrame } from './arraymesh/vertexBuffers.js';
import { customArrayAttribute } from '../../shaders/template/surfaceAttributes.js';
import { FIRST_CORNER_LAST } from '../../shaders/template/emulatedPoints.js';
import {
  VERTEX_STAGE_BONES_ATTRIBUTE,
  VERTEX_STAGE_WEIGHTS_ATTRIBUTE,
  withSurfaceStarts,
} from '../../shaders/spatial/meshAttributes.js';

/** A surface's `ARRAY_BONES` and `ARRAY_WEIGHTS`, four a vertex, each weight as its stored unorm16. */
export interface SurfaceBones {
  indices: Uint16Array;
  weights: Float32Array;
}

export interface SurfaceSkinBounds {
  readonly surface: Aabb;
  readonly bones: readonly Aabb[];
}

/** One surface as Godot's mesh arrays hold it: front faces clockwise, UV with V down. */
export interface GodotSurface {
  /** `xyz` per vertex. */
  positions: Float32Array;
  /** `xyz` per vertex, or undefined for a surface with no ARRAY_NORMAL. */
  normals?: Float32Array;
  /** `xyzw` per vertex, `w` the binormal sign, or undefined for a surface with no ARRAY_TANGENT. */
  tangents?: Float32Array;
  /** The normals and tangents to draw, where they differ from those above: the stored lanes' centres. */
  drawnFrame?: NormalFrame;
  /** The stored RGBA8 bytes per vertex, or undefined for a surface with no ARRAY_COLOR. */
  colors?: Uint8Array;
  /** `uv` per vertex with V down, or undefined for a surface with no ARRAY_TEX_UV. */
  uvs?: Float32Array;
  /** `uv` per vertex with V down, or undefined for a surface with no ARRAY_TEX_UV2. */
  uv2s?: Float32Array;
  /** The bones that skin each vertex, or undefined for a surface with no ARRAY_BONES. */
  bones?: SurfaceBones;
  /** A saved surface keeps its box even when only a neighbouring surface uses the skeleton. */
  bounds?: SurfaceSkinBounds;
  hasBlendShapes?: boolean;
  /** What the vertex stage reads as BONE_INDICES and BONE_WEIGHTS, when it differs from `bones`. */
  vertexStageBones?: SurfaceBones;
  /** CUSTOM0 to CUSTOM3 as the vertex stage reads them, four lanes per vertex, each undefined when absent. */
  customs?: readonly (Float32Array | undefined)[];
  /** Three per triangle, or one per drawn point. */
  indices: ArrayLike<number>;
  /** A triangle surface's LODs, finest first, or undefined for none. */
  lods?: readonly GodotLod[];
  /**
   * `'points'` for Godot's `PRIMITIVE_POINTS`: one point per index, drawn at the material's point
   * size. `'lines'` for `PRIMITIVE_LINES` and `PRIMITIVE_LINE_STRIP`: two indices per segment.
   * Undefined for a triangle surface.
   */
  primitive?: 'points' | 'lines';
}

/** What one three object draws of a Godot mesh: triangles, points or line segments. */
export type SurfacePrimitive = 'triangles' | 'points' | 'lines';

/** Set on the geometry of a points or lines surface, which a drawer mounts as `Points` or `LineSegments`. */
const DRAWN_PRIMITIVE = 'godotPrimitive';

/** Set on the geometry of skinned surfaces: the bones each surface addresses, in surface order. */
const SURFACE_BONE_COUNTS = 'godotSurfaceBoneCounts';
const SURFACE_SKIN_BOUNDS = 'godotSurfaceSkinBounds';
const BLEND_SHAPES = 'godotBlendShapes';

/** @canonical Read the stored surface and bone boxes from a skinned geometry in draw order */
export function surfaceSkinBounds(
  geometry: THREE.BufferGeometry
): readonly (SurfaceSkinBounds | undefined)[] | undefined {
  return geometry.userData[SURFACE_SKIN_BOUNDS] as readonly (SurfaceSkinBounds | undefined)[] | undefined;
}

/** Forward+ uses the instance's vertex buffer for every surface (mesh_storage.cpp:1051,1473). */
export function hasInstanceVertices(geometry: THREE.BufferGeometry): boolean {
  return geometry.hasAttribute('skinIndex') || geometry.userData[BLEND_SHAPES] === true;
}

/** Bones addressed by vertices or stored boxes on each surface (rendering_server.cpp:925). */
export function surfaceBoneCounts(geometry: THREE.BufferGeometry): readonly number[] | undefined {
  return geometry.userData[SURFACE_BONE_COUNTS] as readonly number[] | undefined;
}

/**
 * The primitive `godotSurfacesGeometry` built `geometry` for.
 * @perFrame
 */
export function geometryPrimitive(geometry: THREE.BufferGeometry): SurfacePrimitive {
  return (geometry.userData[DRAWN_PRIMITIVE] as SurfacePrimitive | undefined) ?? 'triangles';
}

/** Marks `target` as drawing the primitive `source` draws, for a geometry rebuilt from another. */
export function copyDrawnPrimitive(source: THREE.BufferGeometry, target: THREE.BufferGeometry): void {
  const primitive = geometryPrimitive(source);
  if (primitive !== 'triangles') markDrawnPrimitive(target, primitive);
}

/** Marks `geometry` as drawing `primitive`, which a canvas mesh drawer mounts as its three object. */
export function markDrawnPrimitive(geometry: THREE.BufferGeometry, primitive: SurfacePrimitive): void {
  geometry.userData[DRAWN_PRIMITIVE] = primitive;
}

/** The surfaces one three object draws, as one geometry with a draw group per surface, in order. */
export interface SurfacePart<S extends GodotSurface> {
  geometry: THREE.BufferGeometry;
  surfaces: readonly S[];
}

/** A three draw has one primitive type and skins either all or none of its vertices. */
export function godotSurfaceParts<S extends GodotSurface>(surfaces: readonly S[]): SurfacePart<S>[] {
  const parts: SurfacePart<S>[] = [];
  function append(group: S[]) {
    if (group.length) parts.push({ geometry: godotSurfacesGeometry(group), surfaces: group });
  }
  for (const primitive of [undefined, 'points', 'lines']) {
    const group = surfaces.filter((surface) => surface.primitive === primitive);
    if (group.length > 1 && group.some((s) => s.bones) && group.some((s) => !s.bones)) {
      append(group.filter((s) => s.bones));
      append(group.filter((s) => !s.bones));
    } else append(group);
  }
  return parts;
}

/**
 * The surfaces of one primitive type as one geometry: all triangles, all points or all lines. Points
 * and lines keep their indices in order and get a normal for every vertex, as Godot's default
 * buffer gives one.
 */
export function godotSurfacesGeometry(surfaces: readonly GodotSurface[]): THREE.BufferGeometry {
  const primitive = surfaces.length > 0 ? surfaces[0]!.primitive : undefined;
  const isListed = primitive !== undefined && surfaces.every((s) => s.primitive === primitive);
  const geometry = new THREE.BufferGeometry();

  const vertexCountOf = (surface: GodotSurface) => surface.positions.length / 3;
  const totalVertices = surfaces.reduce((n, s) => n + vertexCountOf(s), 0);
  const totalIndices = surfaces.reduce((n, s) => n + s.indices.length, 0);
  // Godot's baked normals and tangents only when every surface has them, else three derives
  // them: mixing the two across groups looks inconsistent.
  const useDecodedNormals = surfaces.length > 0 && surfaces.every((s) => s.normals);
  const useDecodedTangents = surfaces.length > 0 && surfaces.every((s) => s.tangents);
  // Skinning is all or nothing: three skins a whole geometry, so a surface without bones would
  // draw at the origin of bone 0.
  const isSkinned = surfaces.length > 0 && surfaces.every((s) => s.bones);

  const positions = new Float32Array(totalVertices * 3);
  // A surface with no colour reads white beside one that has colours (`mesh_storage.cpp:86-97`).
  const colors = surfaces.some((s) => s.colors) ? new Uint8Array(totalVertices * 4).fill(255) : undefined;
  // A surface with no UV reads (0, 0), the image's top-left (`mesh_storage.cpp:103`).
  const uvs = surfaces.length > 0 ? new Float32Array(totalVertices * 2) : undefined;
  // UV2 keeps Godot's top-down V, which the UV2 binding samples, and a surface without one keeps
  // (0, 0), where Godot samples it.
  const uv2s = surfaces.some((s) => s.uv2s) ? new Float32Array(totalVertices * 2) : undefined;
  const normals = useDecodedNormals || isListed ? new Float32Array(totalVertices * 3) : undefined;
  // three builds `vBitangent = cross(normal, tangent) * w`, Godot's binormal
  // (`scene_forward_clustered.glsl:756`), so the tangents pass through as Godot wrote them.
  const tangents = useDecodedTangents ? new Float32Array(totalVertices * 4) : undefined;
  const skin = isSkinned
    ? { indices: new Uint16Array(totalVertices * 4), weights: new Float32Array(totalVertices * 4) }
    : undefined;
  const indices = indexArray(totalIndices, totalVertices);
  const customs = customArrays(surfaces, totalVertices);
  // A surface with no bones beside one with them, which skins none, reads zeros (`mesh_storage.cpp:135-157`).
  const vertexStageBones =
    surfaces.some((s) => s.bones) && (!isSkinned || surfaces.some((s) => s.vertexStageBones))
      ? { indices: new Uint16Array(totalVertices * 4), weights: new Float32Array(totalVertices * 4) }
      : undefined;

  let vertexBase = 0;
  let indexBase = 0;
  const vertexStarts: number[] = [];
  surfaces.forEach((surface, surfaceIndex) => {
    const vertexCount = vertexCountOf(surface);
    const indexCount = surface.indices.length;
    vertexStarts.push(vertexBase);
    positions.set(surface.positions, vertexBase * 3);
    if (colors && surface.colors) colors.set(surface.colors, vertexBase * 4);
    if (uvs) {
      if (surface.uvs) uvs.set(surface.uvs, vertexBase * 2);
      // Flip the whole range, a surface with no UV too: flipping only the written ones mixes two V spaces.
      for (let i = 0; i < vertexCount; i++) {
        const v = (vertexBase + i) * 2 + 1;
        uvs[v] = bottomUpV(uvs[v]!);
      }
    }
    if (uv2s && surface.uv2s) uv2s.set(surface.uv2s, vertexBase * 2);
    if (normals) {
      if (surface.normals) normals.set(surface.drawnFrame?.normals ?? surface.normals, vertexBase * 3);
      else setDefaultPointNormals(normals, vertexBase, vertexCount);
    }
    if (tangents && surface.tangents)
      tangents.set(surface.drawnFrame?.tangents ?? surface.tangents, vertexBase * 4);
    if (skin && surface.bones) {
      skin.indices.set(surface.bones.indices, vertexBase * 4);
      skin.weights.set(surface.bones.weights, vertexBase * 4);
    }
    const stageBones = surface.vertexStageBones ?? surface.bones;
    if (vertexStageBones && stageBones) {
      vertexStageBones.indices.set(stageBones.indices, vertexBase * 4);
      vertexStageBones.weights.set(stageBones.weights, vertexBase * 4);
    }
    customs.forEach((values, custom) => {
      const surfaceValues = surface.customs?.[custom];
      if (values && surfaceValues) values.set(surfaceValues, vertexBase * 4);
    });
    // Re-base each surface's indices into the merged vertex array. A triangle's winding reverses:
    // Godot fronts triangles clockwise and three.js counter-clockwise, so without the swap every
    // face is back-culled. A point or a segment has no winding.
    if (isListed) {
      for (let i = 0; i < indexCount; i++) indices[indexBase + i] = surface.indices[i]! + vertexBase;
    } else {
      for (let i = 0; i + 2 < indexCount; i += 3) {
        indices[indexBase + i] = surface.indices[i]! + vertexBase;
        indices[indexBase + i + 1] = surface.indices[i + 2]! + vertexBase;
        indices[indexBase + i + 2] = surface.indices[i + 1]! + vertexBase;
      }
    }
    geometry.addGroup(indexBase, indexCount, surfaceIndex);
    vertexBase += vertexCount;
    indexBase += indexCount;
  });

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  if (colors) geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
  if (uvs) geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (uv2s) geometry.setAttribute(UV2_ATTRIBUTE, new THREE.BufferAttribute(uv2s, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  if (normals) {
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  } else {
    geometry.computeVertexNormals();
  }
  if (tangents) geometry.setAttribute('tangent', new THREE.BufferAttribute(tangents, 4));
  if (skin) {
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skin.indices, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skin.weights, 4));
  }
  if (vertexStageBones) {
    geometry.setAttribute(
      VERTEX_STAGE_BONES_ATTRIBUTE,
      new THREE.BufferAttribute(vertexStageBones.indices, 4)
    );
    geometry.setAttribute(
      VERTEX_STAGE_WEIGHTS_ATTRIBUTE,
      new THREE.BufferAttribute(vertexStageBones.weights, 4)
    );
  }
  customs.forEach((values, custom) => {
    if (values)
      geometry.setAttribute(
        customArrayAttribute(custom),
        new THREE.BufferAttribute(values, CUSTOM_ARRAY_LANES)
      );
  });
  if (isListed) geometry.userData[DRAWN_PRIMITIVE] = primitive;
  if (surfaces.some((s) => s.hasBlendShapes)) geometry.userData[BLEND_SHAPES] = true;
  if (surfaces.some((s) => s.bones))
    geometry.userData[SURFACE_BONE_COUNTS] = surfaces.map((s) => boneCountOf(s));
  if (surfaces.some((s) => s.bounds)) geometry.userData[SURFACE_SKIN_BOUNDS] = surfaces.map((s) => s.bounds);
  // After the normals: three derives missing ones from every index, and the LODs' would count twice.
  if (surfaces.some((s) => s.lods?.length))
    appendSurfaceLods(
      geometry,
      surfaces.map((s) => s.lods ?? []),
      vertexStarts
    );
  return withSurfaceStarts(geometry, vertexStarts);
}

/** Each custom array any surface has, zeros where a surface lacks it (`mesh_storage.cpp:120-131`). */
function customArrays(
  surfaces: readonly GodotSurface[],
  totalVertices: number
): (Float32Array | undefined)[] {
  return Array.from({ length: ARRAY_CUSTOM_COUNT }, (_, custom) =>
    surfaces.some((s) => s.customs?.[custom]) ? new Float32Array(totalVertices * 4) : undefined
  );
}

function boneCountOf({ bones, bounds }: GodotSurface): number {
  if (!bones) return 0;
  const stored = bounds?.bones.length ?? 0;
  return bones.indices.reduce((highest, bone) => Math.max(highest, bone + 1), stored);
}

/** Where Godot's corners sit in a triangle the loader swapped, and in one the vertex stage then turned. */
const SWAPPED_CORNERS = [0, 2, 1] as const;
const TURNED_CORNERS = [2, 1, 0] as const;

/**
 * Each triangle's vertices in Godot's winding, undoing the loader's swap and the vertex stage's turn.
 *
 * @canonical A geometry's triangles in Godot's winding
 */
export function godotTriangleVertices(geometry: THREE.BufferGeometry): Uint32Array {
  const index = geometry.getIndex()?.array;
  // The draw range ends before the LODs that follow the full surfaces.
  const vertexCount = Math.min(
    index ? index.length : geometry.getAttribute('position').count,
    geometry.drawRange.count
  );
  const vertices = new Uint32Array(vertexCount - (vertexCount % 3));
  const corners = geometry.userData[FIRST_CORNER_LAST] === 3 ? TURNED_CORNERS : SWAPPED_CORNERS;
  for (let slot = 0; slot < vertices.length; slot += 3) {
    for (let corner = 0; corner < 3; corner++) {
      const stored = slot + corners[corner]!;
      vertices[slot + corner] = index ? index[stored]! : stored;
    }
  }
  return vertices;
}

/** An index array of `length`, wide enough to address `vertexCount` vertices. */
function indexArray(length: number, vertexCount: number): Uint16Array | Uint32Array {
  return vertexCount > 65535 ? new Uint32Array(length) : new Uint16Array(length);
}

/** Gives `count` vertices from `firstVertex` the normal Godot lights a surface with no ARRAY_NORMAL with. */
function setDefaultPointNormals(normals: Float32Array, firstVertex: number, count: number): void {
  for (let i = 0; i < count; i++) normals[(firstVertex + i) * 3 + 2] = MESH_DEFAULT_NORMAL_Z;
}
