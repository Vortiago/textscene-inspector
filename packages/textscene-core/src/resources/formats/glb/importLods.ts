import * as THREE from 'three';
import { GODOT_TRIANGLE_CORNER_ORDER } from '../../../godot/import/gltf';
import { generateLods, type GeneratedLod, type LodSourceSurface } from '../../../godot/import/generateLods';
import { geometryPrimitive } from '../../meshes/godotSurface';
import { setSurfaceLods } from '../../meshes/surfaceLods';
import { UV2_ATTRIBUTE } from '../../meshes/uv2';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** LODs follow the indices; the draw range keeps the full surface (resource_importer_scene.cpp:2715). */
export function addImportLods(root: THREE.Object3D, normalMergeAngle: number): void {
  const surfaces = new Set<THREE.BufferGeometry>();
  root.traverse((object) => {
    if (object instanceof THREE.Mesh && geometryPrimitive(object.geometry) === 'triangles')
      surfaces.add(object.geometry);
  });
  for (const geometry of surfaces) addLods(geometry, normalMergeAngle);
}

function addLods(geometry: THREE.BufferGeometry, normalMergeAngle: number): void {
  const corners = cornersOf(geometry);
  // Godot keeps only the vertices a triangle uses, in their order (`gltf_document.cpp:1496-1515`).
  const kept = keptVertices(corners, geometry.getAttribute('position').count);
  const lods = generateLods(godotSurface(geometry, corners, kept), normalMergeAngle);
  if (lods.length === 0) return;

  const lodIndexCount = lods.reduce((count, lod) => count + lod.indices.length, 0);
  const indices = new Uint32Array(corners.length + lodIndexCount);
  indices.set(corners);
  let start = corners.length;
  const table = lods.map((lod) => {
    writeInThreeWinding(indices, start, lod, kept.vertices);
    const entry = { edgeLength: lod.distance, start, count: lod.indices.length };
    start += lod.indices.length;
    return entry;
  });
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setDrawRange(0, corners.length);
  setSurfaceLods(geometry, [table]);
}

/** The geometry's triangles as three draws them: its index, or each vertex in turn. */
function cornersOf(geometry: THREE.BufferGeometry): Uint32Array {
  if (geometry.index) return Uint32Array.from(geometry.index.array as ArrayLike<number>);
  return Uint32Array.from({ length: geometry.getAttribute('position').count }, (_, vertex) => vertex);
}

interface KeptVertices {
  /** Each kept vertex's index in the geometry. */
  vertices: Uint32Array;
  /** Each geometry vertex's index among the kept, for a kept vertex. */
  keptIndex: Int32Array;
}

function keptVertices(corners: Uint32Array, vertexCount: number): KeptVertices {
  const keptIndex = new Int32Array(vertexCount).fill(-1);
  for (const corner of corners) keptIndex[corner] = 0;
  const vertices: number[] = [];
  keptIndex.forEach((mark, vertex) => {
    if (mark === -1) return;
    keptIndex[vertex] = vertices.length;
    vertices.push(vertex);
  });
  return { vertices: Uint32Array.from(vertices), keptIndex };
}

/** The surface's arrays as `ImporterMesh` holds them, with each triangle's corners in Godot's order. */
function godotSurface(
  geometry: THREE.BufferGeometry,
  corners: Uint32Array,
  kept: KeptVertices
): LodSourceSurface {
  const lanes = (name: string, width: number) => {
    const attribute = geometry.getAttribute(name) as Attribute | undefined;
    return attribute && keptLanes(attribute, kept.vertices, width);
  };
  const indices = new Uint32Array(corners.length);
  for (let i = 0; i < corners.length; i += 3)
    GODOT_TRIANGLE_CORNER_ORDER.forEach(
      (from, to) => (indices[i + to] = kept.keptIndex[corners[i + from]!]!)
    );
  return {
    positions: lanes('position', 3)!,
    normals: lanes('normal', 3),
    tangents: lanes('tangent', 4),
    uvs: lanes('uv', 2),
    uv2s: lanes(UV2_ATTRIBUTE, 2),
    colors: lanes('color', 4),
    indices,
    isDeformable: geometry.hasAttribute('skinIndex') || Object.keys(geometry.morphAttributes).length > 0,
  };
}

/** A lane past the attribute's own reads as 1, as the alpha of a glTF RGB colour. */
function keptLanes(attribute: Attribute, vertices: Uint32Array, width: number): Float32Array {
  const lanes = new Float32Array(vertices.length * width);
  vertices.forEach((vertex, kept) => {
    for (let lane = 0; lane < width; lane++)
      lanes[kept * width + lane] = lane < attribute.itemSize ? attribute.getComponent(vertex, lane) : 1;
  });
  return lanes;
}

/** `lod`'s triangles at `start`, back in the geometry's vertices and three's corner order. */
function writeInThreeWinding(
  target: Uint32Array,
  start: number,
  lod: GeneratedLod,
  vertices: Uint32Array
): void {
  for (let i = 0; i < lod.indices.length; i += 3)
    GODOT_TRIANGLE_CORNER_ORDER.forEach(
      (from, to) => (target[start + i + to] = vertices[lod.indices[i + from]!]!)
    );
}
