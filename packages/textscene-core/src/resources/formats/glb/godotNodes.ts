/**
 * The Godot nodes a loaded glTF stands for, tagged on the objects GLTFLoader builds for them: the
 * name and the node paths of Godot's importer. A scene's node path into the glTF names the Godot
 * node, which GLTFLoader spells otherwise or builds no object for. The tag sits in `userData`,
 * which a clone copies.
 */

import * as THREE from 'three';
import type { GLTFReference } from 'three/addons/loaders/GLTFLoader.js';
import { GiMode } from '../../../godot/scene/geometryInstance';
import type { EnumValue } from '../../../godot/classdb/enumNames';
import type { GltfImportNames } from '../../../godot/import/gltfImportNames';
import type { GltfSceneNode } from '../../../godot/import/gltfImportScene';
import { parentPathOf } from '../../../utils/nodePath';
import type { Bone } from '../../../nodes/3d/skeleton3d/skeletonPose';
import { vector3Scaled } from '../../../godot/math/vector';
import type { Transform3D } from '../../../godot/math/transform3d';
import { storedVector3 } from '../../../godot/math/real';
import { gltfBoneTable } from './gltfBoneTable';
import { childNodesOfMesh, isMeshInstance, meshInstanceSurfaces, skinnedSurfaces } from './meshInstances';

type BoneTables = ReadonlyMap<string, readonly Bone[]>;

interface ImportedScene {
  /** In tree order, among them the nodes three has no object for. */
  readonly nodes: readonly GltfSceneNode[];
  /** By the path of each Skeleton3D. Absent from a GLB that holds none. */
  readonly bones?: BoneTables;
  readonly scale: number;
  readonly isRootVisible: boolean;
}

// eslint-disable-next-line no-restricted-syntax -- cloneWithMaterials shares the imported scene across roots
const importedScenes = new WeakMap<THREE.Object3D, ImportedScene>();

export function shareImportedScene(source: THREE.Object3D, clone: THREE.Object3D): void {
  const imported = importedScenes.get(source);
  if (imported) importedScenes.set(clone, imported);
}

export function importedBoneTables(root: THREE.Object3D): BoneTables | undefined {
  return importedScenes.get(root)?.bones;
}

export function bakedBoneScale(root: THREE.Object3D): number {
  return importedScenes.get(root)?.scale ?? 1;
}

// resource_importer_scene.cpp:573-586
/** Scales the origin of each node and bone rest, and each bone position. No basis changes. */
export function bakeImportedScene(root: THREE.Object3D, scale: number): void {
  const imported = importedScenes.get(root);
  if (!imported) return;
  const scaled = (transform: Transform3D): Transform3D => ({
    ...transform,
    origin: storedVector3(vector3Scaled(transform.origin, scale)),
  });
  const nodes = imported.nodes.map((node) => ({
    ...node,
    transform: node.transform && scaled(node.transform),
  }));
  const scaledBone = (bone: Bone): Bone => ({
    ...bone,
    position: vector3Scaled(bone.position, scale),
    rest: { ...bone.rest, origin: vector3Scaled(bone.rest.origin, scale) },
  });
  const bones =
    imported.bones && new Map([...imported.bones].map(([path, table]) => [path, table.map(scaledBone)]));
  importedScenes.set(root, { ...imported, nodes, bones, scale });
}

/** Gives each mesh instance of the import the `gi_mode` that its import sidecar sets. */
export function setImportedGiMode(root: THREE.Object3D, giMode: EnumValue<typeof GiMode>): void {
  const imported = importedScenes.get(root);
  if (!imported || giMode === GiMode.STATIC) return;
  const nodes = imported.nodes.map((node) =>
    node.className === 'MeshInstance3D'
      ? { ...node, properties: { ...node.properties, gi_mode: String(giMode) } }
      : node
  );
  importedScenes.set(root, { ...imported, nodes });
}

const TAG_KEY = 'textsceneGodot';

export type GodotFrameKind = 'skeleton' | 'boneAttachment';

/** A node the importer adds that three has no object of its own for. */
export interface GodotFrame {
  path: string;
  kind: GodotFrameKind;
}

/** Written by `tagGodotNodes` and `markFrameGroup`. A list is absent on an object that holds none. */
interface GodotTag {
  name?: string;
  paths?: string[];
  frames?: GodotFrame[];
  joint?: { skeleton: string; index: number; name: string };
  /** The path of the Skeleton3D or BoneAttachment3D the object holds the children of. */
  frameGroup?: string;
  /** The glTF transform of a mesh, camera or light that Godot makes a bone. */
  rest?: { position: THREE.Vector3Tuple; quaternion: THREE.QuaternionTuple; scale: THREE.Vector3Tuple };
  /** Set on a skinned mesh that Godot moves below its Skeleton3D. */
  skinnedPath?: string;
  sceneRoot?: true;
}

const NO_NODES: readonly GltfSceneNode[] = Object.freeze([]);
const NO_PATHS: readonly string[] = Object.freeze([]);
const NO_FRAMES: readonly GodotFrame[] = Object.freeze([]);

type Associations = ReadonlyMap<unknown, GLTFReference>;

function tagOf(object: THREE.Object3D): GodotTag | undefined {
  return object.userData[TAG_KEY] as GodotTag | undefined;
}

/**
 * Tags `root`, the object Godot's importer makes the scene root, and each object under it with the
 * Godot name and node paths of the glTF node it stands for. Requires `tagMeshInstances` first.
 *
 * The mesh, camera or light GLTFLoader puts under a bone stands for the node Godot names after the
 * bone, so it takes the bone's name. Godot's own nodes with no object of GLTFLoader's answer to the
 * nearest object that moves with them: a BoneAttachment3D to its bone, and a Skeleton3D to the
 * object above its first bone.
 */
export function tagGodotNodes(
  root: THREE.Object3D,
  associations: Associations,
  { nodes, scene, isRootVisible }: Pick<GltfImportNames, 'nodes' | 'scene' | 'isRootVisible'>
): void {
  const objectsByNode = new Map<number, THREE.Object3D>();
  root.traverse((object) => {
    const node = associations.get(object)?.nodes;
    if (node !== undefined) objectsByNode.set(node, object);
  });
  root.traverse((object) => {
    const node = associations.get(object)?.nodes;
    const name = node === undefined ? boneContentName(object, associations, nodes) : nodes[node]?.name;
    object.userData[TAG_KEY] = name === undefined ? {} : { name };
  });
  root.userData[TAG_KEY].sceneRoot = true;

  const objectOf = (godotNode: GltfSceneNode): THREE.Object3D | undefined => {
    const object = objectsByNode.get(godotNode.gltfNode);
    if (godotNode.kind === 'skeleton') return object?.parent ?? undefined;
    if (godotNode.kind === 'animationPlayer' || !object) return undefined;
    // A joint with a mesh holds it in a child object, which is the node Godot puts in the bone's BoneAttachment3D.
    return godotNode.kind === 'node' && nodes[godotNode.gltfNode]?.bone
      ? (boneContent(object, associations) ?? object)
      : object;
  };
  const skeletons = new Map<string, readonly Bone[]>();
  for (const { path, bones } of scene) {
    if (bones) skeletons.set(path, gltfBoneTable(nodes, bones));
  }
  const bones = skeletons.size ? skeletons : undefined;
  importedScenes.set(root, { nodes: scene, bones, scale: 1, isRootVisible });
  for (const godotNode of scene) {
    const object = objectOf(godotNode);
    const tag = object && tagOf(object);
    if (!tag) continue;
    if (godotNode.kind === 'node') (tag.paths ??= []).push(godotNode.path);
    else if (godotNode.kind !== 'animationPlayer') {
      (tag.frames ??= []).push({ path: godotNode.path, kind: godotNode.kind });
      if (godotNode.bones) tagBones(godotNode.bones, godotNode.path, objectsByNode, nodes);
    }
    if (skinnedSurfaces(object).length && skeletons.has(parentPathOf(godotNode.path) ?? '')) {
      tag.skinnedPath = godotNode.path;
    }
    if (
      godotNode.kind === 'node' &&
      nodes[godotNode.gltfNode]?.bone &&
      objectsByNode.get(godotNode.gltfNode) === object
    ) {
      tag.rest = localParts(object);
    }
  }
}

/** Puts `replacement` where `object` stood, with its children. A root has no parent to place it in. */
export function replaceGlbObject<T extends THREE.Object3D>(object: THREE.Object3D, replacement: T): T {
  replacement.children = object.children;
  object.children = [];
  for (const child of replacement.children) child.parent = replacement;
  const parent = object.parent;
  if (!parent) return replacement;
  parent.children[parent.children.indexOf(object)] = replacement;
  replacement.parent = parent;
  object.parent = null;
  return replacement;
}

// Godot leaves a spatial node for the children when a mesh moves to its skeleton (gltf_document.cpp:4525).
export function separateSkeletonParent(mesh: THREE.Object3D): THREE.Object3D {
  const parent = mesh.parent;
  const tag = tagOf(mesh);
  if (!tag?.skinnedPath || tag.joint || !childNodesOfMesh(mesh).length) return mesh;
  const surfaces = meshInstanceSurfaces(mesh).filter((surface) => surface !== mesh);
  const holder = new THREE.Group();
  holder.visible = mesh.visible;
  holder.layers.mask = mesh.layers.mask;
  holder.position.copy(mesh.position);
  holder.quaternion.copy(mesh.quaternion);
  holder.scale.copy(mesh.scale);
  holder.userData[TAG_KEY] = {
    name: tag.name,
    paths: tag.paths?.filter((path) => path !== tag.skinnedPath),
    frames: tag.frames,
    sceneRoot: tag.sceneRoot,
  } satisfies GodotTag;
  tag.paths = [tag.skinnedPath];
  delete tag.frames;
  replaceGlbObject(mesh, holder);
  if (surfaces.length) mesh.add(...surfaces);
  holder.add(mesh);
  mesh.position.setScalar(0);
  mesh.quaternion.identity();
  mesh.scale.setScalar(1);
  if (!parent) {
    delete tag.sceneRoot;
    shareImportedScene(mesh, holder);
    holder.animations = mesh.animations;
    mesh.animations = [];
  }
  return holder;
}

function tagBones(
  bones: readonly number[],
  skeletonPath: string,
  objectsByNode: ReadonlyMap<number, THREE.Object3D>,
  nodes: GltfImportNames['nodes']
): void {
  for (const [index, bone] of bones.entries()) {
    const object = objectsByNode.get(bone);
    const tag = object && tagOf(object);
    if (tag) tag.joint = { skeleton: skeletonPath, index, name: nodes[bone]!.bone!.name };
  }
}

/** The mesh, camera or light GLTFLoader puts below the bone object `bone`, if it holds one. */
function boneContent(bone: THREE.Object3D, associations: Associations): THREE.Object3D | undefined {
  return bone.children.find((child) => isBoneContent(child) && associations.get(child)?.nodes === undefined);
}

function isBoneContent(object: THREE.Object3D): boolean {
  return isMeshInstance(object) || 'isCamera' in object || 'isLight' in object;
}

/** The name of the node a bone's mesh, camera or light stands for: the bone's, as in the BoneAttachment3D. */
function boneContentName(
  object: THREE.Object3D,
  associations: Associations,
  nodes: GltfImportNames['nodes']
): string | undefined {
  const bone = nodes[associations.get(object.parent)?.nodes ?? -1];
  return bone?.bone && isBoneContent(object) ? bone.name : undefined;
}

/**
 * The name Godot gives the glTF node `object` stands for, or undefined for any other object.
 * @perFrame
 */
export function godotNodeName(object: THREE.Object3D): string | undefined {
  return tagOf(object)?.name;
}

/** Godot paths below the GLB root. A mesh and its placeholder share an object until frame setup. */
export function godotNodePaths(object: THREE.Object3D): readonly string[] {
  return tagOf(object)?.paths ?? NO_PATHS;
}

/**
 * Every Skeleton3D and BoneAttachment3D that `object` stands in for, which three has no object for:
 * a Skeleton3D stands in for the object above its first bone, and a BoneAttachment3D follows its
 * bone. Such an object holds the node's place in space, so a node attached below the path rides
 * with it. It holds no property of the node.
 */
export function godotFrames(object: THREE.Object3D): readonly GodotFrame[] {
  return tagOf(object)?.frames ?? NO_FRAMES;
}

/** The nodes Godot's importer builds below `root`, a parent before its children. */
export function godotScene(root: THREE.Object3D): readonly GltfSceneNode[] {
  return importedScenes.get(root)?.nodes ?? NO_NODES;
}

/** Whether the import leaves the scene root visible. */
export const isImportedRootVisible = (root: THREE.Object3D): boolean =>
  importedScenes.get(root)?.isRootVisible ?? true;

/** The path below `root` of the AnimationPlayer that holds the clips of the GLB, or null for none. */
export function importedPlayerPath(root: THREE.Object3D): string | null {
  return godotScene(root).find(({ kind }) => kind === 'animationPlayer')?.path ?? null;
}

export function godotJoint(object: THREE.Object3D): GodotTag['joint'] {
  return tagOf(object)?.joint;
}

/** Makes `group` the object of the Skeleton3D or BoneAttachment3D at `framePath`, which holds its children. */
export function markFrameGroup(group: THREE.Object3D, framePath: string): void {
  group.userData[TAG_KEY] = { frameGroup: framePath } satisfies GodotTag;
}

/** The path of the Skeleton3D or BoneAttachment3D that `object` is the group of, or undefined. */
export function frameGroupPath(object: THREE.Object3D): string | undefined {
  return tagOf(object)?.frameGroup;
}

export function localParts(object: THREE.Object3D) {
  return {
    position: object.position.toArray(),
    quaternion: object.quaternion.toArray(),
    scale: object.scale.toArray(),
  };
}

/** If GLTFLoader creates only a content object, use its original glTF transform for the bone. */
export function godotBoneRest(object: THREE.Object3D): GodotTag['rest'] {
  return tagOf(object)?.rest;
}

/** Whether `object` is a skinned mesh that Godot moves below its Skeleton3D. */
export function isUnderGodotSkeleton(object: THREE.Object3D): boolean {
  return tagOf(object)?.skinnedPath !== undefined;
}

/**
 * Whether `object` is the root of a loaded glTF, whose tags are its own and not an outer glTF's.
 * @perFrame
 */
export function isGodotSceneRoot(object: THREE.Object3D): boolean {
  return tagOf(object)?.sceneRoot === true;
}
