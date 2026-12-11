import * as THREE from 'three';
import { generateTangents } from 'three/addons/libs/mikktspace.module.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { GODOT_TRIANGLE_CORNER_ORDER, isTriangleList } from '../../../godot/import/gltf';
import { setShapeTangents } from '../../../shaders/spatial/shapeTangents';
import { primitiveJsonOf } from './primitiveJson';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** Without UVs, none: the renderer makes up the tangent the import would (`gltf_document.cpp:1720-1734`). */
export function addImportTangents(root: THREE.Object3D, gltf: GLTF): void {
  const surfaces = new Set<THREE.BufferGeometry>();
  root.traverse((object) => {
    if (object instanceof THREE.Mesh && importsAsTriangles(object, gltf)) surfaces.add(object.geometry);
  });
  for (const geometry of surfaces) {
    if (geometry.hasAttribute('tangent')) continue;
    const surface = triangleSurface(geometry);
    if (!surface) continue;
    const tangents = generatedTangents(surface);
    geometry.setAttribute('tangent', new THREE.BufferAttribute(tangents, 4));
    const shapes = shapeSurfaces(geometry, surface);
    if (shapes.length)
      setShapeTangents(
        geometry,
        shapes.map((shape) =>
          storedShapeTangents(
            movesSurface(shape, surface) ? generatedTangents(shape) : tangents,
            tangents,
            geometry.morphTargetsRelative
          )
        )
      );
  }
}

/** A strip stays a strip in Godot, which generates tangents for a triangle list only. */
function importsAsTriangles(mesh: THREE.Mesh, gltf: GLTF): boolean {
  const primitive = primitiveJsonOf(mesh, gltf);
  return primitive !== undefined && isTriangleList(primitive);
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

/** Each shape whole, as the import builds it (`gltf_document.cpp:1813-1854`). */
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

/** A shape that moves no position or normal regenerates the base's tangents, so it skips the run. */
function movesSurface(shape: GltfTriangleSurface, base: GltfTriangleSurface): boolean {
  const differs = (a: ArrayLike<number>, b: ArrayLike<number>) =>
    Array.prototype.some.call(a, (lane: number, index: number) => lane !== b[index]);
  return differs(shape.positions, base.positions) || differs(shape.normals, base.normals);
}

/** As the surface holds its other shapes: offsets from the base's when relative, else whole. */
function storedShapeTangents(
  shape: Float32Array,
  base: Float32Array,
  isRelative: boolean
): THREE.BufferAttribute {
  const stored = new Float32Array((base.length / 4) * 3);
  for (let lane = 0; lane < stored.length; lane++) {
    const source = Math.floor(lane / 3) * 4 + (lane % 3);
    stored[lane] = isRelative ? shape[source]! - base[source]! : shape[source]!;
  }
  return new THREE.BufferAttribute(stored, 3);
}

function lanesOf(attribute: Attribute): Float32Array {
  const lanes = new Float32Array(attribute.count * attribute.itemSize);
  for (let vertex = 0; vertex < attribute.count; vertex++)
    for (let lane = 0; lane < attribute.itemSize; lane++)
      lanes[vertex * attribute.itemSize + lane] = attribute.getComponent(vertex, lane);
  return lanes;
}

interface GltfTriangleSurface {
  readonly positions: ArrayLike<number>;
  readonly normals: ArrayLike<number>;
  readonly uvs: ArrayLike<number>;
  readonly indices?: ArrayLike<number>;
}

/** Four floats a vertex, the binormal's sign last (`gltf_document.cpp:1758-1760`). */
function generatedTangents(surface: GltfTriangleSurface): Float32Array {
  const corners = godotCorners(surface);
  const cornerTangents = generateTangents(
    cornerValues(surface.positions, 3, corners),
    cornerValues(surface.normals, 3, corners),
    cornerValues(surface.uvs, 2, corners)
  );
  const signs = binormalSigns(surface, corners, cornerTangents);
  const tangents = new Float32Array((surface.positions.length / 3) * 4);
  // The last corner of a vertex writes it last (`surface_tool.cpp:1136-1153`).
  corners.forEach((vertex, corner) => {
    tangents.set(cornerTangents.subarray(corner * 4, corner * 4 + 3), vertex * 4);
    tangents[vertex * 4 + 3] = signs[corner]!;
  });
  return tangents;
}

function godotCorners({ positions, indices }: GltfTriangleSurface): Uint32Array {
  const count = indices ? indices.length : positions.length / 3;
  const vertexAt = (corner: number) => (indices ? indices[corner]! : corner);
  return Uint32Array.from({ length: count }, (_, corner) =>
    vertexAt(corner - (corner % 3) + GODOT_TRIANGLE_CORNER_ORDER[corner % 3]!)
  );
}

function cornerValues(values: ArrayLike<number>, width: number, corners: Uint32Array): Float32Array {
  const out = new Float32Array(corners.length * width);
  corners.forEach((vertex, corner) => {
    for (let lane = 0; lane < width; lane++) out[corner * width + lane] = values[vertex * width + lane]!;
  });
  return out;
}

/** mikktspace's default bitangent turned round, where no triangle gives the vertex a UV direction. */
const UNDIRECTED_BINORMAL = new THREE.Vector3(0, -1, 0);

/** `surface_tool.cpp:487`, `:1151`: three's mikktspace returns no bitangent, so it is summed here. */
function binormalSigns(
  surface: GltfTriangleSurface,
  corners: Uint32Array,
  cornerTangents: Float32Array
): Int8Array {
  const bitangents = cornerBitangents(surface, corners);
  const groups = weldGroups(surface, corners, cornerTangents);
  const sums: THREE.Vector3[] = [];
  groups.forEach((group, corner) => (sums[group] ??= new THREE.Vector3()).add(bitangents[corner]!));
  const normal = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  return Int8Array.from(corners, (vertex, corner) => {
    normal.fromArray(surface.normals, vertex * 3);
    tangent.fromArray(cornerTangents, corner * 4);
    const bitangent = sums[groups[corner]!]!;
    if (bitangent.lengthSq() > 0) binormal.copy(bitangent).negate();
    else binormal.copy(UNDIRECTED_BINORMAL);
    return binormal.dot(normal.cross(tangent)) < 0 ? -1 : 1;
  });
}

/** Position, normal, UV and the corner's tangent: `mikktspace.c` welds by the first three. */
const WELD_LANES = 12;

/** Each corner's group of corners with equal weld lanes, numbered from 0; hashed, not joined into strings. */
function weldGroups(
  surface: GltfTriangleSurface,
  corners: Uint32Array,
  cornerTangents: Float32Array
): Uint32Array {
  const lanes = weldLanes(surface, corners, cornerTangents);
  const words = new Uint32Array(lanes.buffer);
  const byHash = new Map<number, number[]>();
  const firstCorners: number[] = [];
  const sameLanes = (a: number, b: number) => {
    for (let lane = 0; lane < WELD_LANES; lane++)
      if (words[a * WELD_LANES + lane] !== words[b * WELD_LANES + lane]) return false;
    return true;
  };
  return Uint32Array.from(corners, (_, corner) => {
    const hash = hashOf(words, corner * WELD_LANES);
    const candidates = byHash.get(hash) ?? byHash.set(hash, []).get(hash)!;
    const found = candidates.find((group) => sameLanes(firstCorners[group]!, corner));
    if (found !== undefined) return found;
    candidates.push(firstCorners.length);
    return firstCorners.push(corner) - 1;
  });
}

function weldLanes(
  { positions, normals, uvs }: GltfTriangleSurface,
  corners: Uint32Array,
  cornerTangents: Float32Array
): Float32Array {
  const lanes = new Float32Array(corners.length * WELD_LANES);
  corners.forEach((vertex, corner) => {
    const at = corner * WELD_LANES;
    for (let lane = 0; lane < 3; lane++) lanes[at + lane] = positions[vertex * 3 + lane]!;
    for (let lane = 0; lane < 3; lane++) lanes[at + 3 + lane] = normals[vertex * 3 + lane]!;
    for (let lane = 0; lane < 2; lane++) lanes[at + 6 + lane] = uvs[vertex * 2 + lane]!;
    lanes.set(cornerTangents.subarray(corner * 4, corner * 4 + 4), at + 8);
  });
  // Plus zero turns -0 into 0: the weld compares values, and the two are equal.
  for (let lane = 0; lane < lanes.length; lane++) lanes[lane]! += 0;
  return lanes;
}

/** FNV-1a over one corner's weld lanes. */
function hashOf(words: Uint32Array, start: number): number {
  let hash = 0x811c9dc5;
  for (let lane = start; lane < start + WELD_LANES; lane++) hash = Math.imul(hash ^ words[lane]!, 0x01000193);
  return hash >>> 0;
}

/** `mikktspace.c` `InitTriInfo` eq. 19 and `EvalTspace`, each corner's share by its angle. */
function cornerBitangents(
  { positions, normals, uvs }: GltfTriangleSurface,
  corners: Uint32Array
): THREE.Vector3[] {
  const bitangents: THREE.Vector3[] = [];
  const points = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  const texels = [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] as const;
  const raw = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const next = new THREE.Vector3();
  const previous = new THREE.Vector3();
  const across = (v: THREE.Vector3) => v.addScaledVector(normal, -normal.dot(v)).normalize();
  for (let first = 0; first < corners.length; first += 3) {
    for (let at = 0; at < 3; at++) {
      points[at]!.fromArray(positions, corners[first + at]! * 3);
      texels[at]!.fromArray(uvs, corners[first + at]! * 2);
    }
    const [p0, p1, p2] = points;
    const [t0, t1, t2] = texels;
    const area = (t1.x - t0.x) * (t2.y - t0.y) - (t1.y - t0.y) * (t2.x - t0.x);
    for (let at = 0; at < 3; at++) {
      const bitangent = new THREE.Vector3();
      bitangents.push(bitangent);
      if (area === 0) continue;
      normal.fromArray(normals, corners[first + at]! * 3);
      raw
        .subVectors(p2, p0)
        .multiplyScalar(t1.x - t0.x)
        .addScaledVector(previous.subVectors(p1, p0), -(t2.x - t0.x))
        .multiplyScalar(Math.sign(area));
      const here = points[at]!;
      const angle = across(next.subVectors(points[(at + 1) % 3]!, here)).angleTo(
        across(previous.subVectors(points[(at + 2) % 3]!, here))
      );
      bitangent.copy(across(raw)).multiplyScalar(angle);
    }
  }
  return bitangents;
}
