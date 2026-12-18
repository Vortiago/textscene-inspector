import * as THREE from 'three';
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import { GODOT_TRIANGLE_CORNER_ORDER } from '../../../godot/import/gltf';
import type { LodGeneration } from '../../../parser/importParser';
import { skeletonFrame } from './skinnedMeshSpace';
import { generateLods, type LodSourceSurface } from '../../../godot/import/generateLods';
import { geometryPrimitive } from '../../meshes/godotSurface';
import { appendSurfaceLods } from '../../meshes/surfaceLods';
import { UV2_ATTRIBUTE } from '../../meshes/uv2';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** `meshIds` holds each glTF mesh's import id (resource_importer_scene.cpp:2715). */
export function addImportLods(
  root: THREE.Object3D,
  associations: GLTFParser['associations'],
  meshIds: readonly string[],
  generation: LodGeneration
): void {
  root.updateMatrixWorld(true);
  const done = new Set<THREE.BufferGeometry>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || done.has(object.geometry)) return;
    if (geometryPrimitive(object.geometry) !== 'triangles') return;
    const mesh = associations.get(object)?.meshes;
    const normalMergeAngle = generation.normalMergeAngle(meshIds[mesh ?? -1] ?? '');
    if (normalMergeAngle === null) return;
    done.add(object.geometry);
    addLods(object, normalMergeAngle);
  });
}

function addLods(mesh: THREE.Mesh, normalMergeAngle: number): void {
  const { geometry } = mesh;
  const corners = cornersOf(geometry);
  // Godot keeps only the vertices a triangle uses, in their order (`gltf_document.cpp:1496-1515`).
  const kept = keptVertices(corners, geometry.getAttribute('position').count);
  const lods = generateLods(godotSurface(mesh, corners, kept), normalMergeAngle);
  if (lods.length === 0) return;

  if (!geometry.index) geometry.setIndex(new THREE.BufferAttribute(corners, 1));
  const inGeometry = lods.map((lod) => ({
    edgeLength: lod.distance,
    indices: Uint32Array.from(lod.indices, (vertex) => kept.vertices[vertex]!),
  }));
  appendSurfaceLods(geometry, [inGeometry], [0]);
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
function godotSurface(mesh: THREE.Mesh, corners: Uint32Array, kept: KeptVertices): LodSourceSurface {
  const { geometry } = mesh;
  const lanes = (name: string, width: number) => {
    const attribute = geometry.getAttribute(name) as Attribute | undefined;
    return attribute && keptLanes(attribute, kept.vertices, width);
  };
  const indices = new Uint32Array(corners.length);
  for (let i = 0; i < corners.length; i += 3)
    GODOT_TRIANGLE_CORNER_ORDER.forEach(
      (from, to) => (indices[i + to] = kept.keptIndex[corners[i + from]!]!)
    );
  const positions = lanes('position', 3)!;
  return {
    positions,
    posedPositions: mesh instanceof THREE.SkinnedMesh ? restPosed(mesh, positions, kept.vertices) : undefined,
    normals: lanes('normal', 3),
    tangents: lanes('tangent', 4),
    uvs: lanes('uv', 2),
    uv2s: lanes(UV2_ATTRIBUTE, 2),
    colors: lanes('color', 4),
    indices,
    isDeformable: geometry.hasAttribute('skinIndex') || Object.keys(geometry.morphAttributes).length > 0,
  };
}

/** `positions` in the skeleton's rest pose (importer_mesh.cpp:345-358, resource_importer_scene.cpp:2569). */
function restPosed(mesh: THREE.SkinnedMesh, positions: Float32Array, vertices: Uint32Array): Float32Array {
  const frame = skeletonFrame(mesh);
  const toFrame = frame ? frame.matrixWorld.clone().invert() : new THREE.Matrix4();
  const poses = mesh.skeleton.bones.map((bone, bind) =>
    toFrame.clone().multiply(bone.matrixWorld).multiply(mesh.skeleton.boneInverses[bind]!)
  );
  const joints = mesh.geometry.getAttribute('skinIndex');
  const weights = mesh.geometry.getAttribute('skinWeight');
  const posed = new Float32Array(positions.length);
  const vertex = new THREE.Vector3();
  const sum = new THREE.Vector3();
  vertices.forEach((source, kept) => {
    sum.set(0, 0, 0);
    for (let influence = 0; influence < joints.itemSize; influence++) {
      const weight = weights.getComponent(source, influence);
      if (weight < FLOAT_EPSILON) continue;
      const pose = poses[joints.getComponent(source, influence)];
      if (!pose) continue;
      sum.addScaledVector(vertex.fromArray(positions, kept * 3).applyMatrix4(pose), weight);
    }
    sum.toArray(posed, kept * 3);
  });
  return posed;
}

/** `FLT_EPSILON`, below which Godot skips a bone weight (importer_mesh.cpp:281). */
const FLOAT_EPSILON = 1.1920929e-7;

/** A lane past the attribute's own reads as 1, as the alpha of a glTF RGB colour. */
function keptLanes(attribute: Attribute, vertices: Uint32Array, width: number): Float32Array {
  const lanes = new Float32Array(vertices.length * width);
  vertices.forEach((vertex, kept) => {
    for (let lane = 0; lane < width; lane++)
      lanes[kept * width + lane] = lane < attribute.itemSize ? attribute.getComponent(vertex, lane) : 1;
  });
  return lanes;
}
