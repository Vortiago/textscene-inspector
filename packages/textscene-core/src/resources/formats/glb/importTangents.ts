import * as THREE from 'three';
import { generateTangents } from 'three/addons/libs/mikktspace.module.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { GLTF_MODE_TRIANGLES, gltfObjects } from '../../../godot/import/gltf';
import { setShapeTangents } from '../../../shaders/spatial/shapeTangents';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/**
 * Gives each triangle surface of `root` with normals and UVs and no tangents the tangents Godot's glTF import
 * generates, and each of its blend shapes theirs (`gltf_document.cpp:1718`, `:1898-1899`). A surface without
 * UVs gets none: the renderer makes up the same tangent the import would (`:1720-1734`).
 */
export function addImportTangents(root: THREE.Object3D, gltf: GLTF): void {
  const surfaces = new Set<THREE.BufferGeometry>();
  root.traverse((object) => {
    if (object instanceof THREE.Mesh && importsAsTriangles(object, gltf)) surfaces.add(object.geometry);
  });
  for (const geometry of surfaces) {
    const surface = triangleSurface(geometry);
    if (!surface || geometry.getAttribute('tangent')) continue;
    const tangents = generatedTangents(surface);
    geometry.setAttribute('tangent', new THREE.BufferAttribute(tangents, 4));
    const shapes = shapeSurfaces(geometry, surface);
    if (shapes.length)
      setShapeTangents(
        geometry,
        shapes.map((shape) => tangentOffsets(generatedTangents(shape), tangents))
      );
  }
}

/** Whether Godot imports the mesh's glTF primitive as a triangle list: a strip stays a strip. */
function importsAsTriangles(mesh: THREE.Mesh, gltf: GLTF): boolean {
  const { meshes, primitives } = gltf.parser.associations.get(mesh) ?? {};
  if (meshes === undefined || primitives === undefined) return false;
  const json = gltfObjects(gltf.parser.json['meshes'])[meshes];
  const mode = gltfObjects(json?.['primitives'])[primitives]?.['mode'] ?? GLTF_MODE_TRIANGLES;
  return mode === GLTF_MODE_TRIANGLES;
}

function triangleSurface(geometry: THREE.BufferGeometry): GltfTriangleSurface | null {
  const [position, normal, uv] = ['position', 'normal', 'uv'].map((name) => geometry.getAttribute(name));
  if (!position || !normal || !uv) return null;
  return {
    positions: lanesOf(position),
    normals: lanesOf(normal),
    uvs: lanesOf(uv),
    ...(geometry.index && { indices: geometry.index.array }),
  };
}

/** Each blend shape's surface as the import builds it: the base moved by the glTF offsets (`gltf_document.cpp:1813-1854`). */
function shapeSurfaces(geometry: THREE.BufferGeometry, base: GltfTriangleSurface): GltfTriangleSurface[] {
  const { position = [], normal = [] } = geometry.morphAttributes;
  const count = Math.max(position.length, normal.length);
  const moved = (values: ArrayLike<number>, shape: Attribute | undefined) => {
    if (!shape) return values;
    const lanes = lanesOf(shape);
    return geometry.morphTargetsRelative ? lanes.map((lane, index) => lane + values[index]!) : lanes;
  };
  return Array.from({ length: count }, (_, shape) => ({
    ...base,
    positions: moved(base.positions, position[shape]),
    normals: moved(base.normals, normal[shape]),
  }));
}

/** A shape's tangents as offsets from the base's, as three holds glTF's shapes. */
function tangentOffsets(shape: Float32Array, base: Float32Array): THREE.BufferAttribute {
  const offsets = new Float32Array((base.length / 4) * 3);
  for (let lane = 0; lane < offsets.length; lane++) {
    const source = Math.floor(lane / 3) * 4 + (lane % 3);
    offsets[lane] = shape[source]! - base[source]!;
  }
  return new THREE.BufferAttribute(offsets, 3);
}

function lanesOf(attribute: Attribute): Float32Array {
  const lanes = new Float32Array(attribute.count * attribute.itemSize);
  for (let vertex = 0; vertex < attribute.count; vertex++)
    for (let lane = 0; lane < attribute.itemSize; lane++)
      lanes[vertex * attribute.itemSize + lane] = attribute.getComponent(vertex, lane);
  return lanes;
}

/** A triangle surface as a glTF primitive holds it: three floats a position and a normal, two a UV. */
export interface GltfTriangleSurface {
  readonly positions: ArrayLike<number>;
  readonly normals: ArrayLike<number>;
  readonly uvs: ArrayLike<number>;
  readonly indices?: ArrayLike<number>;
}

/**
 * The tangents the glTF import generates for a surface with UVs and no tangents (`gltf_document.cpp:1758-1760`),
 * four floats a vertex with the binormal's sign last.
 */
export function generatedTangents(surface: GltfTriangleSurface): Float32Array {
  const corners = godotCorners(surface);
  const cornerTangents = generateTangents(
    cornerValues(surface.positions, 3, corners),
    cornerValues(surface.normals, 3, corners),
    cornerValues(surface.uvs, 2, corners)
  );
  const signs = binormalSigns(surface, corners, cornerTangents);
  const tangents = new Float32Array((surface.positions.length / 3) * 4);
  // Godot's callback writes each corner's vertex in turn, so the last corner's stays (`surface_tool.cpp:1136-1153`).
  corners.forEach((vertex, corner) => {
    tangents.set(cornerTangents.subarray(corner * 4, corner * 4 + 3), vertex * 4);
    tangents[vertex * 4 + 3] = signs[corner]!;
  });
  return tangents;
}

/** Each triangle's vertices turned clockwise, Godot's front face (`gltf_document.cpp:1488-1493`, `:1700-1714`). */
function godotCorners({ positions, indices }: GltfTriangleSurface): number[] {
  const listed = indices
    ? Array.from(indices)
    : Array.from({ length: positions.length / 3 }, (_, vertex) => vertex);
  return listed.map((_, corner) => listed[corner - (corner % 3) + [0, 2, 1][corner % 3]!]!);
}

function cornerValues(values: ArrayLike<number>, width: number, corners: readonly number[]): Float32Array {
  const out = new Float32Array(corners.length * width);
  corners.forEach((vertex, corner) => {
    for (let lane = 0; lane < width; lane++) out[corner * width + lane] = values[vertex * width + lane]!;
  });
  return out;
}

/**
 * Each corner's `d`, the binormal against the normal crossed with the tangent (`surface_tool.cpp:487`). The
 * binormal is mikktspace's bitangent turned round (`:1151`), which three's mikktspace does not return, so it is
 * summed here as `mikktspace.c` sums it: over the corners of one vertex that share its tangent.
 */
function binormalSigns(
  surface: GltfTriangleSurface,
  corners: readonly number[],
  cornerTangents: Float32Array
): Int8Array {
  const sums = new Map<string, THREE.Vector3>();
  const keys = corners.map((vertex, corner) => {
    const key = `${vertexKey(surface, vertex)}|${Array.from(cornerTangents.subarray(corner * 4, corner * 4 + 4))}`;
    const sum = sums.get(key) ?? sums.set(key, new THREE.Vector3()).get(key)!;
    sum.add(cornerBitangent(surface, corners, corner));
    return key;
  });
  const normal = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  return Int8Array.from(corners, (vertex, corner) => {
    normal.fromArray(surface.normals, vertex * 3);
    tangent.fromArray(cornerTangents, corner * 4);
    const bitangent = sums.get(keys[corner]!)!;
    // A vertex no triangle gives a UV direction keeps mikktspace's default bitangent.
    const binormal = bitangent.lengthSq() > 0 ? bitangent.clone().negate() : new THREE.Vector3(0, -1, 0);
    return binormal.dot(normal.cross(tangent)) < 0 ? -1 : 1;
  });
}

/** The vertex as `mikktspace.c` welds it: by position, normal and UV. */
function vertexKey({ positions, normals, uvs }: GltfTriangleSurface, vertex: number): string {
  const lanes = (values: ArrayLike<number>, width: number) =>
    Array.from({ length: width }, (_, lane) => Math.fround(values[vertex * width + lane]!));
  return [...lanes(positions, 3), ...lanes(normals, 3), ...lanes(uvs, 2)].join();
}

/**
 * The corner's share of its vertex's bitangent: its triangle's `t` direction in UV orientation, at right angles
 * to the normal and weighted by the corner's angle (`mikktspace.c` `InitTriInfo` eq. 19, `EvalTspace`).
 */
function cornerBitangent(
  { positions, normals, uvs }: GltfTriangleSurface,
  corners: readonly number[],
  corner: number
): THREE.Vector3 {
  const first = corner - (corner % 3);
  const point = (at: number) => new THREE.Vector3().fromArray(positions, corners[first + at]! * 3);
  const uv = (at: number) => new THREE.Vector2().fromArray(uvs, corners[first + at]! * 2);
  const [p0, p1, p2] = [point(0), point(1), point(2)];
  const t21 = uv(1).sub(uv(0));
  const t31 = uv(2).sub(uv(0));
  const area = t21.x * t31.y - t21.y * t31.x;
  if (area === 0) return new THREE.Vector3();
  const d1 = p1.clone().sub(p0);
  const d2 = p2.clone().sub(p0);
  const raw = d2.clone().multiplyScalar(t21.x).sub(d1.clone().multiplyScalar(t31.x));
  const normal = new THREE.Vector3().fromArray(normals, corners[corner]! * 3);
  const across = (v: THREE.Vector3) => v.sub(normal.clone().multiplyScalar(normal.dot(v))).normalize();
  const at = corner % 3;
  const [here, next, previous] = [point(at), point((at + 1) % 3), point((at + 2) % 3)];
  const angle = across(next.sub(here)).angleTo(across(previous.sub(here)));
  return across(raw.multiplyScalar(Math.sign(area))).multiplyScalar(angle);
}
