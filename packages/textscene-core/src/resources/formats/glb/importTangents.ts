import * as THREE from 'three';
import { generateTangents } from 'three/addons/libs/mikktspace.module.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { isTriangleList } from '../../../godot/import/gltf';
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
          storedShapeTangents(generatedTangents(shape), tangents, geometry.morphTargetsRelative)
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

export interface GltfTriangleSurface {
  readonly positions: ArrayLike<number>;
  readonly normals: ArrayLike<number>;
  readonly uvs: ArrayLike<number>;
  readonly indices?: ArrayLike<number>;
}

/** Four floats a vertex, the binormal's sign last (`gltf_document.cpp:1758-1760`). */
export function generatedTangents(surface: GltfTriangleSurface): Float32Array {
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

/** Godot's clockwise front face (`gltf_document.cpp:1488-1493`, `:1700-1714`). */
const GODOT_CORNER_ORDER = [0, 2, 1] as const;

function godotCorners({ positions, indices }: GltfTriangleSurface): Uint32Array {
  const count = indices ? indices.length : positions.length / 3;
  const vertexAt = (corner: number) => (indices ? indices[corner]! : corner);
  return Uint32Array.from({ length: count }, (_, corner) =>
    vertexAt(corner - (corner % 3) + GODOT_CORNER_ORDER[corner % 3]!)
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
  const sums = new Map<string, THREE.Vector3>();
  const keys = Array.from(corners, (vertex, corner) => {
    const key = `${vertexKey(surface, vertex)}|${cornerTangents.subarray(corner * 4, corner * 4 + 4).join()}`;
    const sum = sums.get(key) ?? sums.set(key, new THREE.Vector3()).get(key)!;
    sum.add(bitangents[corner]!);
    return key;
  });
  const normal = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  return Int8Array.from(corners, (vertex, corner) => {
    normal.fromArray(surface.normals, vertex * 3);
    tangent.fromArray(cornerTangents, corner * 4);
    const bitangent = sums.get(keys[corner]!)!;
    if (bitangent.lengthSq() > 0) binormal.copy(bitangent).negate();
    else binormal.copy(UNDIRECTED_BINORMAL);
    return binormal.dot(normal.cross(tangent)) < 0 ? -1 : 1;
  });
}

/** `mikktspace.c` welds by position, normal and UV. */
function vertexKey({ positions, normals, uvs }: GltfTriangleSurface, vertex: number): string {
  const lanes = (values: ArrayLike<number>, width: number) =>
    Array.from({ length: width }, (_, lane) => Math.fround(values[vertex * width + lane]!));
  return [...lanes(positions, 3), ...lanes(normals, 3), ...lanes(uvs, 2)].join();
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
