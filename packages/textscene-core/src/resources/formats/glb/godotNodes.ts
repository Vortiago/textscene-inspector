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
import { GLTF_ROOT_CLASS } from '../../../godot/import/gltf';
import type { GltfImportNames } from '../../../godot/import/gltfImportNames';
import type { GltfSceneNode } from '../../../godot/import/gltfImportScene';
import { parentPathOf } from '../../../utils/nodePath';
import type { Bone } from '../../../nodes/3d/skeleton3d/skeletonPose';
import { vector3Scaled } from '../../../godot/math/vector';
import type { Transform3D } from '../../../godot/math/transform3d';
import { storedReal } from '../../../godot/math/real';
import { GODOT_DEFAULT_VISUAL_LAYERS } from '../../../godot/scene/visualLayers';
import { gltfBoneTable } from './gltfBoneTable';
import { childNodesOfMesh, isMeshInstance, meshInstanceSurfaces } from './meshInstances';

type BoneTables = ReadonlyMap<string, readonly Bone[]>;

interface ImportedScene {
  /** In tree order, among them the nodes three has no object for. */
  readonly nodes: readonly GltfSceneNode[];
  /** By the path of each Skeleton3D. Absent from a GLB that holds none. */
  readonly bones?: BoneTables;
  readonly scale: number;
  readonly isRootVisible: boolean;
  /** Absent where the import sidecar names none. */
  readonly rootClass?: string;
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

/** The Godot class of the root of the asset. */
export function importedRootClass(root: THREE.Object3D): string {
  return importedScenes.get(root)?.rootClass ?? GLTF_ROOT_CLASS;
}

export function setImportedRootClass(root: THREE.Object3D, rootClass: string): void {
  const imported = importedScenes.get(root);
  if (imported) importedScenes.set(root, { ...imported, rootClass });
}

export function bakedBoneScale(root: THREE.Object3D): number {
  return importedScenes.get(root)?.scale ?? 1;
}

// resource_importer_scene.cpp:573-586
/** Scales the origin of each node and bone rest, and each bone position. No basis changes. */
export function bakeImportedScene(root: THREE.Object3D, scale: number): void {
  const imported = importedScenes.get(root);
  if (!imported) return;
  // resource_importer_scene.cpp:3159
  const realScale = storedReal(scale);
  const scaled = (transform: Transform3D): Transform3D => ({
    ...transform,
    origin: vector3Scaled(transform.origin, realScale),
  });
  const nodes = imported.nodes.map((node) => ({
    ...node,
    transform: node.transform && scaled(node.transform),
  }));
  const scaledBone = (bone: Bone): Bone => ({
    ...bone,
    position: vector3Scaled(bone.position, realScale),
    rest: scaled(bone.rest),
  });
  const bones =
    imported.bones && new Map([...imported.bones].map(([path, table]) => [path, table.map(scaledBone)]));
  importedScenes.set(root, { ...imported, nodes, bones, scale });
}

/** Writes the values `valuesAt` answers for the path of each mesh instance over those of its node. */
function writeMeshInstances(
  root: THREE.Object3D,
  valuesAt: (path: string) => GltfSceneNode['properties'] | undefined
): void {
  const imported = importedScenes.get(root);
  if (!imported) return;
  const nodes = imported.nodes.map((node) => {
    const values = node.className === 'MeshInstance3D' ? valuesAt(node.path) : undefined;
    return values ? { ...node, properties: { ...node.properties, ...values } } : node;
  });
  importedScenes.set(root, { ...imported, nodes });
}

/** Gives each mesh instance of the import the `gi_mode` that its import sidecar sets. */
export function setImportedGiMode(root: THREE.Object3D, giMode: EnumValue<typeof GiMode>): void {
  if (giMode !== GiMode.STATIC) writeMeshInstances(root, () => ({ gi_mode: String(giMode) }));
}

// resource_importer_scene.cpp:1833-1838
/** Gives the mesh instance at each path of `masks` the `layers` that its import sidecar sets. */
export function setImportedLayers(root: THREE.Object3D, masks: ReadonlyMap<string, number>): void {
  writeMeshInstances(root, (path) => {
    const mask = masks.get(path);
    if (mask === undefined || mask === GODOT_DEFAULT_VISUAL_LAYERS) return undefined;
    return { layers: String(mask >>> 0) };
  });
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
  /** Set on a mesh with a skin, which Godot moves below its Skeleton3D whether or not it has weights. */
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
    // gltf_document.cpp:5888-5922
    const isMovedMesh = godotNode.kind === 'node' && isMeshInstance(object);
    if (isMovedMesh && skeletons.has(parentPathOf(godotNode.path) ?? '')) tag.skinnedPath = godotNode.path;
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

/** An empty group where `object` stands. */
function groupInPlaceOf(object: THREE.Object3D): THREE.Group {
  const group = new THREE.Group();
  group.visible = object.visible;
  group.layers.mask = object.layers.mask;
  group.position.copy(object.position);
  group.quaternion.copy(object.quaternion);
  group.scale.copy(object.scale);
  return group;
}

function handOverRoot(root: THREE.Object3D, replacement: THREE.Object3D): void {
  shareImportedScene(root, replacement);
  replacement.animations = root.animations;
  root.animations = [];
}

function isImportedContent(object: THREE.Object3D, className: string | undefined): boolean {
  if (isMeshInstance(object)) return className === 'MeshInstance3D';
  if ('isCamera' in object) return className === 'Camera3D';
  return className?.endsWith('Light3D') === true;
}

/** Takes out each mesh, camera and light Godot imports no node for. Returns the root, which may be new. */
export function dropUnimportedContent(
  root: THREE.Object3D,
  associations: Associations,
  { contentClasses }: Pick<GltfImportNames, 'contentClasses'>
): THREE.Object3D {
  const isGltfNode = (object: THREE.Object3D) => associations.get(object)?.nodes !== undefined;
  const dropped: THREE.Object3D[] = [];
  root.traverse((object) => {
    if (!isBoneContent(object)) return;
    const node = associations.get(isGltfNode(object) ? object : object.parent)?.nodes;
    if (node !== undefined && !isImportedContent(object, contentClasses.get(node))) dropped.push(object);
  });
  let result = root;
  for (const object of dropped) {
    const nodes = object.children.filter(isGltfNode);
    if (object !== root && !nodes.length) {
      object.removeFromParent();
      continue;
    }
    const group = groupInPlaceOf(object);
    group.name = object.name;
    group.userData[TAG_KEY] = tagOf(object);
    if (object === root) {
      handOverRoot(root, group);
      result = group;
    }
    replaceGlbObject(object, group);
    group.children = nodes;
  }
  return result;
}

// Godot leaves a spatial node for the children when a mesh moves to its skeleton (gltf_document.cpp:4525).
export function separateSkeletonParent(mesh: THREE.Object3D): THREE.Object3D {
  const parent = mesh.parent;
  const tag = tagOf(mesh);
  if (!tag?.skinnedPath || tag.joint || !childNodesOfMesh(mesh).length) return mesh;
  const surfaces = meshInstanceSurfaces(mesh).filter((surface) => surface !== mesh);
  const holder = groupInPlaceOf(mesh);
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
    handOverRoot(mesh, holder);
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

/** The path of the Skeleton3D that Godot moves the skinned mesh `object` below, or undefined for none. */
export function skinnedMeshSkeleton(object: THREE.Object3D): string | undefined {
  const path = tagOf(object)?.skinnedPath;
  return path === undefined ? undefined : parentPathOf(path)!;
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
