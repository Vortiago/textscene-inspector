/**
 * The objects of a loaded glTF that Godot's importer makes a MeshInstance3D, a GeometryInstance3D,
 * and the surfaces each draws. GLTFLoader makes a mesh of one primitive a Mesh and a mesh of
 * several a Group of one Mesh per primitive, so a tag in `userData`, which a clone copies, marks
 * the object that stands for the glTF mesh.
 */

import type * as THREE from 'three';
import type { GLTFReference } from 'three/addons/loaders/GLTFLoader.js';
import { setVisualLayers } from '../../../r3f/visualLayers';
import type { BlendShapeIndices } from '../../../godot/import/gltfBlendShapes';

/** A surface of a MeshInstance3D: a Mesh, or a Points or Line for a non-triangle primitive. */
export type MeshSurface = THREE.Object3D & {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  morphTargetInfluences?: number[];
};

const MESH_INSTANCE_KEY = 'textsceneMeshInstance';
const READS_NO_LIGHTMAP_KEY = 'textsceneReadsNoLightmap';
const BLEND_SHAPE_INDICES_KEY = 'textsceneBlendShapeIndices';
const BLEND_SHAPE_ATTACHMENT_KEY = 'textsceneBlendShapeAttachment';

/**
 * Tags each object under `root` that stands for a glTF node's mesh, from the parser's
 * `associations`. A primitive Mesh of a Group is the Group's surface, unless it is a node itself.
 */
export function tagMeshInstances(
  root: THREE.Object3D,
  associations: ReadonlyMap<unknown, GLTFReference>
): void {
  root.traverse((object) => {
    const association = associations.get(object);
    if (association?.meshes === undefined) return;
    const isPrimitive = association.nodes === undefined && isPrimitiveGroup(associations.get(object.parent));
    if (!isPrimitive) object.userData[MESH_INSTANCE_KEY] = true;
  });
}

/** Whether GLTFLoader built the object for a mesh of several primitives. */
function isPrimitiveGroup(association: GLTFReference | undefined): boolean {
  return association?.meshes !== undefined && association.primitives === undefined;
}

/** Whether Godot imports `object` as a MeshInstance3D. */
export function isMeshInstance(object: THREE.Object3D): boolean {
  return object.userData[MESH_INSTANCE_KEY] === true;
}

/** @canonical Resolve the glTF node that carries a loaded mesh object. */
export function gltfNodeOfMesh(
  object: THREE.Object3D,
  associations: ReadonlyMap<unknown, GLTFReference>
): THREE.Object3D | null {
  if (associations.get(object)?.nodes !== undefined) return object;
  const parent = object.parent;
  return parent && associations.get(parent)?.nodes !== undefined ? parent : null;
}

export function tagBlendShapeIndices(
  object: THREE.Object3D,
  indices: BlendShapeIndices,
  associations: ReadonlyMap<unknown, GLTFReference>
): void {
  object.userData[BLEND_SHAPE_INDICES_KEY] = indices;
  // gltf_document.cpp:4712-4726.
  const node = gltfNodeOfMesh(object, associations);
  if (node && node !== object && !(node as THREE.Bone).isBone) {
    node.userData[BLEND_SHAPE_ATTACHMENT_KEY] = 'node';
    object.userData[BLEND_SHAPE_ATTACHMENT_KEY] = 'mesh';
  }
}

export function blendShapeMeshInstance(object: THREE.Object3D): THREE.Object3D | undefined {
  if (importedBlendShapeIndices(object)) return object;
  if (object.userData[BLEND_SHAPE_ATTACHMENT_KEY] !== 'node') return undefined;
  return object.children.find((child) => child.userData[BLEND_SHAPE_ATTACHMENT_KEY] === 'mesh');
}

export function importedBlendShapeIndices(object: THREE.Object3D): BlendShapeIndices | undefined {
  return object.userData[BLEND_SHAPE_INDICES_KEY] as BlendShapeIndices | undefined;
}

/**
 * Whether the importer unwrapped `object`'s glTF mesh and the previewer could not rebuild the
 * unwrap, so no LightmapGI lightmap fits it. A clone keeps the mark, as it lives in `userData`.
 */
export function readsNoLightmap(object: THREE.Object3D): boolean {
  return object.userData[READS_NO_LIGHTMAP_KEY] === true;
}

/** Marks `object` as `readsNoLightmap`. */
export function markReadsNoLightmap(object: THREE.Object3D): void {
  object.userData[READS_NO_LIGHTMAP_KEY] = true;
}

/** The surfaces a MeshInstance3D object draws, or none for any other object. */
export function meshInstanceSurfaces(object: THREE.Object3D): MeshSurface[] {
  if (!isMeshInstance(object)) return [];
  if (isSurface(object)) return [object];
  return object.children.filter((child): child is MeshSurface => !isMeshInstance(child) && isSurface(child));
}

/** The surfaces of a MeshInstance3D object that a skeleton moves. */
export const skinnedSurfaces = (object: THREE.Object3D): THREE.SkinnedMesh[] =>
  meshInstanceSurfaces(object).filter(
    (surface): surface is MeshSurface & THREE.SkinnedMesh => 'isSkinnedMesh' in surface
  );

/** The children of a mesh object that stand for nodes of the glTF, and for no surface of the mesh. */
export function childNodesOfMesh(mesh: THREE.Object3D): THREE.Object3D[] {
  const surfaces = new Set<THREE.Object3D>(meshInstanceSurfaces(mesh));
  return mesh.children.filter((child) => !surfaces.has(child));
}

/**
 * Sets the render-layer mask of the MeshInstance3D `object` on it and on each surface it draws. A
 * node under it keeps its own mask, as `layers` is per instance.
 */
export function stampMeshInstanceLayers(object: THREE.Object3D, layers: number): void {
  setVisualLayers(object, layers);
  for (const surface of meshInstanceSurfaces(object)) setVisualLayers(surface, layers);
}

function isSurface(object: THREE.Object3D): object is MeshSurface {
  const { geometry, material } = object as Partial<MeshSurface>;
  return geometry !== undefined && material !== undefined;
}
