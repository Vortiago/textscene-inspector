import { indexGlbPaths } from './glbPathLookup';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { boolSlotValue } from '../../../godot/variant/variantBool';
import type * as THREE from 'three';
import type { TscnNode } from '../../../parser/types.js';
import type { LiveNode } from '../../../resources/liveNode.js';
import {
  frameGroupPath,
  godotScene,
  godotJoint,
  godotNodeName,
  isGodotSceneRoot,
} from '../../../resources/formats/glb/godotNodes.js';
import { addAtIndex, insertAtIndex } from '../../../godot/scene/siblingIndex.js';
import { joinPath, parentPathOf, SCENE_ROOT_PATH } from '../../../utils/nodePath.js';
import { perObject } from '@textscene/utils/perObject';

/** Map a THREE.Object3D.type onto a Godot-ish display type. */
function glbDisplayType(threeType: string): string {
  if (threeType === 'Mesh' || threeType === 'SkinnedMesh' || threeType === 'InstancedMesh') {
    return 'Mesh';
  }
  if (threeType === 'Bone') return 'Bone';
  if (threeType === 'Group' || threeType === 'Object3D') return 'Node3D';
  if (threeType.endsWith('Camera')) return 'Camera3D';
  if (threeType.endsWith('Light')) return 'Light';
  return threeType;
}

/**
 * The name Godot's importer gives the glTF node `object` stands for. An object no node names, such
 * as a primitive or a bone, takes three's name, or its type when unnamed.
 */
export function glbObjectName(object: THREE.Object3D): string {
  return godotNodeName(object) ?? (object.name || object.type);
}

function siblingSegment(seen: Map<string, number>, base: string): string {
  let n = seen.get(base) ?? 0;
  if (n === 0) {
    seen.set(base, 1);
    return base;
  }
  while (seen.has(base + '@' + n)) n++;
  seen.set(base, n + 1);
  const segment = base + '@' + n;
  seen.set(segment, 1);
  return segment;
}

/** The display parent of top-level entries precedes the flattened list. */
export const GLB_ROOT_INDEX = -1;

/** A GLB object with its relPath. */
export interface GlbObjectEntry {
  root: THREE.Object3D;
  /** Relative to the GLB root, unique and stable across structurally equal clones. */
  relPath: string;
  object: THREE.Object3D;
  /** The entry's place in the list `flattenGlbObjects` returns. */
  index: number;
}

/**
 * The children of `object` that belong to its GLB: a GLB mounted below it is another tree. The
 * group of a Skeleton3D or BoneAttachment3D is no node of the walk, so its children count as the host's.
 */
function ownChildren(object: THREE.Object3D): readonly THREE.Object3D[] {
  const children = object.children.some(isGodotSceneRoot)
    ? object.children.filter((child) => !isGodotSceneRoot(child))
    : object.children;
  return children.some(isFrameGroup)
    ? children.flatMap((child) => (isFrameGroup(child) ? ownChildren(child) : [child]))
    : children;
}

function isFrameGroup(object: THREE.Object3D): boolean {
  return frameGroupPath(object) !== undefined;
}

/** Cache display paths before prepareGlbJoints splits joints and moves meshes in a mounted clone. */
export const flattenGlbObjects = perObject((root: THREE.Object3D): readonly GlbObjectEntry[] => {
  const out: GlbObjectEntry[] = [];
  const walk = (object: THREE.Object3D, parentPath: string, name: string): void => {
    const relPath = joinPath(parentPath, name);
    out.push(Object.freeze({ root, relPath, object, index: out.length }));
    walkChildren(object, relPath);
  };
  const walkChildren = (parent: THREE.Object3D, parentPath: string): void => {
    const children = ownChildren(parent);
    const seen = new Map<string, number>();
    children.forEach((child) => walk(child, parentPath, siblingSegment(seen, glbObjectName(child))));
  };
  walkChildren(root, '');
  return Object.freeze(out);
});

/** A `GLB`-prefixed type, which counts as a supported display type. */
function glbInternalNodeType(displayType: string): string {
  switch (displayType) {
    case 'Mesh':
      return 'GLBMesh';
    case 'Bone':
      return 'GLBBone';
    case 'Camera3D':
      return 'GLBCamera';
    case 'Light':
      return 'GLBLight';
    default:
      return 'GLBNode';
  }
}

interface GlbRow {
  path: string;
  kind: 'node' | 'skeleton' | 'boneAttachment' | 'bone' | 'part';
  entry: GlbObjectEntry;
  object: THREE.Object3D;
}

const NO_CHILDREN: readonly LiveNode[] = [];
const rowsByInstance = perObject((entries: readonly GlbObjectEntry[]) =>
  perObject((children: readonly LiveNode[]) => buildRows(entries, children))
);

/** Display paths depend on the children of this instance, even when two instances share a template. */
export function glbRows(entries: readonly GlbObjectEntry[], children: readonly LiveNode[] = NO_CHILDREN) {
  return rowsByInstance(entries)(children.length ? children : NO_CHILDREN);
}

function buildRows(entries: readonly GlbObjectEntry[], children: readonly LiveNode[]): readonly GlbRow[] {
  const root = entries[0]?.root;
  if (!root) return [];
  const { nodes, frames } = indexGlbPaths(entries);
  const rows: GlbRow[] = [];
  const paths = new Map<string, number>();
  for (const child of children) {
    if (child.overridesExistingNode) continue;
    paths.set(joinPath(child.glbTargetPath ?? child.instanceSubPath ?? '', child.name), 1);
  }
  const nodePaths = new Map<string, string>();
  const bones = new Map<string, string>();
  const meshes = new Map<number, THREE.Object3D>();
  const scene = godotScene(root);
  // A skinned mesh can have a separate spatial holder for its children.
  for (const { path, gltfNode } of scene) {
    const object = nodes.get(path)?.object;
    if (object && 'isSkinnedMesh' in object) meshes.set(gltfNode, object);
  }
  for (const { path, kind, gltfNode } of scene) {
    if (kind === 'animationPlayer') continue;
    const frame = frames.get(path);
    const entry = frame?.entry ?? nodes.get(path);
    if (!entry) continue;
    const object = frame?.host ?? meshes.get(gltfNode) ?? entry.object;
    rows.push({ path, kind, entry, object });
    paths.set(path, 1);
    if (!frame) nodePaths.set(entry.relPath, path);
  }
  for (const entry of entries) {
    const { object, relPath } = entry;
    const joint = godotJoint(object);
    if (!joint && nodePaths.has(relPath)) continue;
    const parent = parentPathOf(relPath) ?? '';
    const base = joint
      ? (bones.get(parent) ?? joint.skeleton)
      : (nodePaths.get(parent) ?? bones.get(parent) ?? '');
    const name = joinPath(base, joint?.name ?? glbObjectName(object));
    const path = siblingSegment(paths, name);
    if (joint) bones.set(relPath, path);
    else nodePaths.set(relPath, path);
    rows.push({ path, kind: joint ? 'bone' : 'part', entry, object });
  }
  return rows;
}

const rowTypes: Partial<Record<GlbRow['kind'], string>> = {
  skeleton: 'Skeleton3D',
  boneAttachment: 'BoneAttachment3D',
  bone: 'Bone',
};

function glbTreeNodes(
  entries: readonly GlbObjectEntry[],
  attached: readonly LiveNode[],
  instanceChildren: readonly LiveNode[]
): TscnNode[] {
  const topLevel: TscnNode[] = [];
  const nodeAt = new Map<string, TscnNode>();
  for (const { path, kind, entry } of glbRows(entries, instanceChildren)) {
    const parentPath = parentPathOf(path);
    const name = parentPath === null ? path : path.slice(parentPath.length + 1);
    const frame = kind === 'skeleton' || kind === 'boneAttachment';
    const displayType = rowTypes[kind] ?? glbDisplayType(entry.object.type);
    const properties: Record<string, unknown> = { glbDisplayType: displayType, glbRelPath: path };
    const rawProperties: Record<string, string> = {};
    if (frame) {
      properties.transform = identityTransform3D();
      properties.visible = true;
      for (const override of instanceChildren) {
        if (!override.overridesExistingNode) continue;
        if (override.name !== name || (override.instanceSubPath ?? '') !== (parentPath ?? '')) continue;
        for (const key of ['transform', 'visible']) {
          const value = override.rawProperties[key];
          if (value !== undefined) rawProperties[key] = value;
        }
        properties.transform = override.properties.transform ?? properties.transform;
        properties.visible = boolSlotValue(rawProperties.visible) ?? true;
      }
    }
    const node: TscnNode = {
      rawProperties,
      name,
      type: glbInternalNodeType(displayType),
      children: [],
      properties,
    };
    nodeAt.set(path, node);
    const parent = nodeAt.get(parentPath ?? '');
    (parent?.children ?? topLevel).push(node);
  }
  for (const child of attached) {
    const parent = nodeAt.get(child.glbTargetPath!);
    if (parent) insertAtIndex(parent.children, child);
  }
  return topLevel;
}

/**
 * Godot's glTF importer puts a model's clips on an `AnimationPlayer` child of the root, and so
 * does this tree. The type is `GLB`-prefixed so `rendersOwnVisual` reports it as drawing.
 */
export const GLB_ANIMATION_PLAYER_NAME = 'AnimationPlayer';
const GLB_ANIMATION_PLAYER_TYPE = 'GLBAnimationPlayer';

/**
 * A child as it stands among the children of a GLB object: one of the GLB's own objects, as the index
 * of its entry, or a node the instancing scene adds.
 */
export type GlbChild = { readonly entry: number } | LiveNode;

/** The viewport keeps object order even where the importer reparents a mesh. */
export function glbChildrenBelow(
  entries: readonly GlbObjectEntry[],
  placed: readonly { node: LiveNode; target: number }[]
): Map<number, GlbChild[]> {
  const childrenOf = new Map<number, GlbChild[]>();
  for (const { node, target } of placed) {
    let children = childrenOf.get(target);
    if (!children) {
      children = childEntryIndices(entries, target).map((entry) => ({ entry }));
      childrenOf.set(target, children);
    }
    insertAtIndex(children, node);
  }
  return childrenOf;
}

/** The indices of the entries directly below the one at `index`: each child's subtree starts the next. */
function childEntryIndices(entries: readonly GlbObjectEntry[], index: number): number[] {
  const children: number[] = [];
  const prefix = index === GLB_ROOT_INDEX ? SCENE_ROOT_PATH : `${entries[index]!.relPath}/`;
  for (let k = index + 1; entries[k]?.relPath.startsWith(prefix); k = glbSubtreeEnd(entries, k)) {
    children.push(k);
  }
  return children;
}

/**
 * The index just past the last entry at or below the one at `index`. `flattenGlbObjects` lists the
 * entries in pre-order, so a subtree is the run of entries whose relPath starts with its own.
 *
 * @canonical The end of a GLB object's subtree among its flattened entries
 */
export function glbSubtreeEnd(entries: readonly GlbObjectEntry[], index: number): number {
  const prefix = `${entries[index]!.relPath}/`;
  let end = index + 1;
  while (entries[end]?.relPath.startsWith(prefix)) end++;
  return end;
}

/**
 * The children of a GLB with nothing attached, built once per GLB object. The live tree asks with
 * the loader's template, which every consumer shares, and asks again for each path it resolves.
 * Entries leave with their object.
 */
const plainChildren = perObject((root: THREE.Object3D) => freezeNodes(buildGlbSceneRootChildren(root, [])));

/** The shared answer is read by every consumer of the GLB, so a write to it throws. */
function freezeNodes(nodes: TscnNode[]): TscnNode[] {
  for (const node of nodes) {
    freezeNodes(node.children);
    Object.freeze(node);
  }
  return Object.freeze(nodes) as TscnNode[];
}

function buildGlbSceneRootChildren(
  root: THREE.Object3D,
  attached: readonly LiveNode[],
  instanceChildren: readonly LiveNode[] = []
): TscnNode[] {
  const entries = flattenGlbObjects(root);
  const nodes = glbTreeNodes(entries, attached, instanceChildren);
  const clips = root.animations;
  if (clips.length > 0) {
    nodes.push({
      rawProperties: {},
      name: GLB_ANIMATION_PLAYER_NAME,
      type: GLB_ANIMATION_PLAYER_TYPE,
      children: [],
      properties: {
        glbDisplayType: 'AnimationPlayer',
        glbRelPath: GLB_ANIMATION_PLAYER_NAME,
        glbClipNames: clips.map((c) => c.name),
      } as Record<string, unknown>,
    });
  }
  return nodes;
}

/**
 * A `GLBSceneRoot`'s tree children: the GLB hierarchy, with `attached` (as `splitAttachedChildren`
 * returns them) below the objects their parent paths name, plus an `AnimationPlayer` when it has
 * clips, and `hostChildren` added to the root after them, each moved to its `index=`. The live
 * tree's step calls it, and so does the viewport's draw order, so the tree's rows,
 * `resolveLiveEntry` and the viewport place the same children the same way.
 *
 * @canonical The children of a GLB scene root
 */
export function glbSceneRootChildren(
  root: THREE.Object3D,
  attached: readonly LiveNode[],
  hostChildren: readonly LiveNode[] = [],
  instanceChildren: readonly LiveNode[] = hostChildren.length ? [...attached, ...hostChildren] : attached
): TscnNode[] {
  // Attaching writes into the nodes, so an attached list builds its own copy.
  const objects = instanceChildren.length
    ? buildGlbSceneRootChildren(root, attached, instanceChildren)
    : plainChildren(root);
  return hostChildren.length > 0 ? addAtIndex<TscnNode>(objects, ...hostChildren) : objects;
}

/** `hostChildren` in the order they stand among the children of the GLB `root`. */
export function glbHostChildrenInOrder(root: THREE.Object3D, hostChildren: readonly LiveNode[]): LiveNode[] {
  const host = new Set<TscnNode>(hostChildren);
  return glbSceneRootChildren(root, [], hostChildren).filter((child): child is LiveNode => host.has(child));
}
