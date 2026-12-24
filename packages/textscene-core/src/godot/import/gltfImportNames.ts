/**
 * The node and mesh names Godot 4.6.3's glTF importer gives a file: `_assign_node_names`
 * (`gltf_document.cpp:3968-3996`), the bone names of `_create_skeletons` (`skin_tool.cpp:560-628`)
 * and the parse steps they depend on. A scene's node path into an instanced glTF names these, not
 * the names three's loader gives.
 */

import { gltfObjects, isGltfJsonObject, usesGodotSingleRoot, type GltfJsonObject } from './gltf.js';
import { gltfImportScene, type GltfSceneNode, type GltfSceneSourceNode } from './gltfImportScene.js';
import { cameraContent, lightContent, type GltfNodeContent } from './gltfNodeContent.js';
import { gltfSkeletonBones, type ImportNode } from './gltfSkeletons.js';
import { gltfNodeTransform, type GltfNodeTransform } from './importerBasis.js';
import { validateNodeName } from '../string/nodeName.js';

/** The `.import` options that change the names and the nodes. */
export interface GltfImportOptions {
  /** `gltf/naming_version`: 0 for Godot 4.0 or 4.1, 1 for 4.2 to 4.4, 2 for 4.5 or later. */
  namingVersion: number;
  /** `nodes/import_as_skeleton_bones`. */
  importAsSkeletonBones: boolean;
  /** `animation/import`. */
  importsAnimations: boolean;
  /** The file's name without its extension, which names an unnamed scene. */
  fileName: string;
}

/** `gltf/naming_version`'s default (`editor_scene_importer_gltf.cpp:87`). */
export const DEFAULT_GLTF_NAMING_VERSION = 2;

export interface GltfNodeName {
  /** The node name, or for a bone the name of the nodes its BoneAttachment3D holds. */
  name: string;
  // A bone name can contain dots. A node name cannot.
  bone?: { name: string; parent: number; transform: GltfNodeTransform };
}

/** Godot's `unique_names`, filled by `_gen_unique_name_static` (`gltf_document.cpp:7223-7242`). */
class UniqueNames {
  /** Grows only: `take` adds node and mesh names, and `boneNames` adds bone names before 4.5. */
  readonly used = new Set<string>();
  /** Each base's first number not yet tried. `used` only grows, so every number below it is taken. */
  private readonly nextIndex = new Map<string, number>();

  /** The validated name, numbered from 2 until it is unused. */
  take(name: string): string {
    const base = validateNodeName(name);
    let unique = base;
    let index = this.nextIndex.get(base) ?? 2;
    if (this.used.has(unique)) {
      for (unique = `${base}${index}`; this.used.has(unique); unique = `${base}${index}`) index++;
      this.nextIndex.set(base, index + 1);
    }
    this.used.add(unique);
    return unique;
  }
}

/** `_gen_unique_bone_name` (`skin_tool.cpp:792-812`): `_2` onwards, unlike a node name. */
function uniqueBoneName(used: Set<string>, name: string): string {
  const base = name.replace(/[:/]/g, '_') || 'bone';
  let unique = base;
  for (let index = 2; used.has(unique); index++) unique = `${base}_${index}`;
  used.add(unique);
  return unique;
}

/**
 * The bone names by node. Before 4.5 every bone is unique against the node names and every other
 * bone. From 4.5 a bone is unique against the node names and its own skeleton's bones.
 */
function boneNames(
  nodes: readonly GltfJsonObject[],
  skeletons: readonly (readonly number[])[],
  usedNames: Set<string>,
  namingVersion: number
): Map<number, string> {
  const byNode = new Map<number, string>();
  for (const bones of skeletons) {
    const used = namingVersion < 2 ? usedNames : new Set(usedNames);
    for (const bone of bones) byNode.set(bone, uniqueBoneName(used, text(nodes[bone]!['name'])));
  }
  return byNode;
}

function indexes(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((entry): entry is number => Number.isInteger(entry)) : [];
}

function index(value: unknown): number {
  return Number.isInteger(value) ? (value as number) : -1;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** `_parse_nodes` (`gltf_document.cpp:563-652`): the graph with parents and heights. */
function importNodes(nodes: readonly GltfJsonObject[]): ImportNode[] {
  const parents = nodes.map(() => -1);
  nodes.forEach((node, i) => {
    for (const child of indexes(node['children'])) {
      // `ERR_CONTINUE` keeps a child's first parent.
      if (child < nodes.length && parents[child] === -1) parents[child] = i;
    }
  });
  const heights = new Map<number, number>();
  const heightOf = (node: number): number => {
    const parent = parents[node]!;
    if (parent < 0) return 0;
    const height = heights.get(node) ?? 1 + heightOf(parent);
    heights.set(node, height);
    return height;
  };
  return nodes.map((node, i) => ({
    children: indexes(node['children']).filter((child) => child < nodes.length),
    parent: parents[i]!,
    height: heightOf(i),
    mesh: index(node['mesh']),
    skin: index(node['skin']),
    joint: false,
  }));
}

/** The first `gltf/naming_version` whose roots are the nodes that the loaded scene lists. */
export const LISTED_ROOTS_NAMING_VERSION = 2;

function parentlessNodes(nodes: readonly ImportNode[]): number[] {
  return nodes.flatMap(({ parent }, node) => (parent < 0 ? [node] : []));
}

// gltf_document.cpp:655-676
/** The roots of an import below `LISTED_ROOTS_NAMING_VERSION`: each node with no parent. */
export function parentlessGltfNodes(json: GltfJsonObject): number[] {
  return parentlessNodes(importNodes(gltfObjects(json['nodes'])));
}

/** `_parse_scenes` (`gltf_document.cpp:527-561`): the loaded scene's root nodes and its name. */
function loadedScene(json: GltfJsonObject, fileName: string): { roots: number[]; name: string } {
  const scenes = gltfObjects(json['scenes']);
  const scene = scenes[Number.isInteger(json['scene']) ? (json['scene'] as number) : 0];
  if (!scene) return { roots: [], name: '' };
  const name = text(scene['name']);
  return { roots: indexes(scene['nodes']), name: name !== '' && !name.startsWith('Scene') ? name : fileName };
}

/** The name `_assign_node_names` gives an unnamed node, by what it holds. */
function unnamedNodeName(node: GltfJsonObject, namingVersion: number): string {
  if (index(node['mesh']) >= 0) return 'Mesh';
  if (index(node['camera']) >= 0) return namingVersion === 0 ? 'Camera3D' : 'Camera';
  return 'Node';
}

/** A clip as the glTF importer stores it: its name, and whether its name made the clip loop. */
export interface GltfClip {
  name: string;
  loops: boolean;
}

/** What the importer names a file's nodes, meshes and animations, each list by glTF index. */
export interface GltfImportNames {
  nodes: GltfNodeName[];
  /**
   * Each mesh's `<scene>_<mesh>` made unique (`gltf_document.cpp:1434`). It is also the mesh's
   * import id, which keys its `_subresources` settings (`resource_importer_scene.cpp:2625`).
   */
  meshes: string[];
  /** Null for an animation the importer skips because it lacks channels or samplers. */
  animations: (GltfClip | null)[];
  /** The nodes of the scene the importer builds, which a scene's node path into the glTF names. */
  scene: GltfSceneNode[];
  /** Whether the scene root is visible, which only a `GODOT_single_root` file decides. */
  isRootVisible: boolean;
  /** The class of the mesh, camera or light the scene holds for a glTF node, the root included. */
  contentClasses: ReadonlyMap<number, string>;
  /** Each glTF node whose keys the importer reads, a bone outside the loaded scene included. */
  sceneNodes: ReadonlySet<number>;
}

/** The names of `json`, the parsed glTF document. A document with no `nodes` names none. */
export function gltfImportNames(json: unknown, options: GltfImportOptions): GltfImportNames {
  if (!isGltfJsonObject(json))
    return {
      nodes: [],
      meshes: [],
      animations: [],
      scene: [],
      isRootVisible: true,
      contentClasses: new Map(),
      sceneNodes: new Set(),
    };
  const { namingVersion, importAsSkeletonBones, importsAnimations, fileName } = options;
  const names = new UniqueNames();
  // `_parse_scenes` reserves the name before it reads anything (`gltf_document.cpp:528`).
  names.take('Skeleton3D');
  const loaded = loadedScene(json, fileName);
  const sceneName =
    namingVersion === 0 && gltfObjects(json['scenes']).length > 0 ? names.take(loaded.name) : loaded.name;

  const nodeObjects = gltfObjects(json['nodes']);
  const nodes = importNodes(nodeObjects);
  const roots = namingVersion < LISTED_ROOTS_NAMING_VERSION ? parentlessNodes(nodes) : loaded.roots;
  const skinJoints = gltfObjects(json['skins']).map((skin) =>
    indexes(skin['joints']).filter((j) => j < nodes.length)
  );
  const skeletons = gltfSkeletonBones(
    nodes,
    skinJoints,
    importAsSkeletonBones ? roots : [],
    importAsSkeletonBones || namingVersion < 2
  );
  const skeletonOfBone = new Map(
    skeletons.flatMap((bones, i) => bones.map((bone): [number, number] => [bone, i]))
  );
  const bones = new Set(skeletonOfBone.keys());

  const sceneNames = nodeObjects.map((node, i) => {
    if (bones.has(i)) return null;
    const name = text(node['name']);
    if (name !== '') return names.take(name);
    const unnamed = unnamedNodeName(node, namingVersion);
    return names.take(namingVersion === 0 ? names.take(unnamed) : unnamed);
  });
  // `_parse_meshes` names each mesh before `_create_skeletons` names a bone (`gltf_document.cpp:1434`).
  const meshes = gltfObjects(json['meshes']).map((mesh) =>
    names.take(`${sceneName}_${text(mesh['name']) || 'mesh'}`)
  );
  const bonesByNode = boneNames(nodeObjects, skeletons, names.used, namingVersion);

  const nodeNames = sceneNames.map((name, i): GltfNodeName => {
    if (name !== null) return { name };
    const boneName = bonesByNode.get(i)!;
    return {
      name: validateNodeName(boneName),
      bone: { name: boneName, parent: nodes[i]!.parent, transform: nodeObjects[i]! },
    };
  });
  const animations = gltfObjects(json['animations']);
  const contents: NodeContents = {
    meshCount: meshes.length,
    cameras: gltfObjects(json['cameras']),
    lights: lightDefinitions(json),
  };
  const {
    nodes: scene,
    isRootVisible,
    contentClasses,
    sceneNodes,
  } = gltfImportScene({
    nodes: nodes.map((node, i) => sceneSourceNode(node, nodeObjects[i]!, nodeNames[i]!.name, contents)),
    rootNodes: roots.filter((root) => root < nodes.length),
    skeletons,
    skinSkeletons: skinJoints.map((joints) => skeletonOfBone.get(joints[0] ?? -1) ?? -1),
    singleRoot: usesGodotSingleRoot(json),
    namingVersion,
    hasAnimations: importsAnimations && animations.some(isImportedAnimation),
  });
  return {
    nodes: nodeNames,
    meshes,
    animations: animationNames(animations),
    scene,
    isRootVisible,
    contentClasses,
    sceneNodes,
  };
}

// gltf_document.cpp:600-615
function nodeExtension(node: GltfJsonObject, name: string): GltfJsonObject {
  const extensions = node['extensions'];
  const extension = isGltfJsonObject(extensions) ? extensions[name] : undefined;
  return isGltfJsonObject(extension) ? extension : {};
}

/** The light definitions, read whether or not `extensionsUsed` names the extension. */
function lightDefinitions(json: GltfJsonObject): GltfJsonObject[] {
  return gltfObjects(nodeExtension(json, 'KHR_lights_punctual')['lights']);
}

/** What a document's nodes name by index. */
interface NodeContents {
  readonly meshCount: number;
  readonly cameras: readonly GltfJsonObject[];
  readonly lights: readonly GltfJsonObject[];
}

// gltf_document.cpp:4521-4547
function nodeContent(node: GltfJsonObject, { cameras, lights }: NodeContents): GltfNodeContent | null {
  if (index(node['mesh']) >= 0) return null;
  const camera = index(node['camera']);
  if (camera >= 0) return cameraContent(cameras[camera]);
  const light = index(nodeExtension(node, 'KHR_lights_punctual')['light']);
  return light >= 0 ? lightContent(lights[light]) : null;
}

function sceneSourceNode(
  node: ImportNode,
  object: GltfJsonObject,
  name: string,
  contents: NodeContents
): GltfSceneSourceNode {
  const { children, parent, joint, mesh, skin } = node;
  return {
    name,
    children,
    parent,
    joint,
    mesh: mesh < contents.meshCount ? mesh : -1,
    skin,
    content: nodeContent(object, contents),
    transform: gltfNodeTransform(object),
    isVisible: nodeExtension(object, 'KHR_node_visibility')['visible'] !== false,
  };
}

/** Whether `_parse_animations` keeps the animation: it needs channels and samplers (`:3741-3743`). */
function isImportedAnimation(animation: GltfJsonObject): boolean {
  return Array.isArray(animation['channels']) && Array.isArray(animation['samplers']);
}

/** `_parse_animations` (`gltf_document.cpp:3735-3756`): each animation that has channels and samplers. */
function animationNames(animations: readonly GltfJsonObject[]): (GltfClip | null)[] {
  const taken = new Set<string>();
  const clips = animations.map((animation) => {
    if (!isImportedAnimation(animation)) return null;
    const name = text(animation['name']);
    const lower = name.toLowerCase();
    const loops = ['loop', 'cycle'].some((word) => lower.startsWith(word) || lower.endsWith(word));
    return { name: name && uniqueAnimationName(name, taken), loops };
  });
  // Reserve explicit animation names before assigning defaults to unnamed clips.
  for (const clip of clips) {
    if (clip?.name === '') clip.name = uniqueAnimationName('Animation', taken);
  }
  return clips;
}

/**
 * `_gen_unique_animation_name` (`gltf_document.cpp:475-495`): the name as `_sanitize_animation_name`
 * leaves it (`:470-473`), or the first of `name2`, `name3` and so on that no earlier animation took.
 */
function uniqueAnimationName(name: string, taken: Set<string>): string {
  const sanitised = validateNodeName(name).replace(/[/:,[]/g, '_');
  let unique = sanitised;
  for (let index = 2; taken.has(unique); index++) unique = `${sanitised}${index}`;
  taken.add(unique);
  return unique;
}
