import { indexGlbPaths } from './glbPathLookup';
import type * as THREE from 'three';
import type { LiveNode } from '../../../resources/liveNode.js';
import type { GlbPart } from '../../../scene/nodeHandle.js';
import {
  frameGroupPath,
  godotScene,
  godotJoint,
  godotNodeName,
  importedPlayerPath,
  isGodotSceneRoot,
  isUnderGodotSkeleton,
} from '../../../resources/formats/glb/godotNodes.js';
import { insertAtIndex } from '../../../godot/scene/siblingIndex.js';
import { joinPath, nodeNameOf, parentPathOf, SCENE_ROOT_PATH } from '../../../utils/nodePath.js';
import { perObject } from '@textscene/utils/perObject';
import { firstWith } from '../../../utils/keyedLookup.js';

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

/** Written only by {@link flattenGlbObjects}: a GLB with no object below its root has an empty list. */
const listOrigins = perObject((_: readonly GlbObjectEntry[]): { root?: THREE.Object3D } => ({}));

/** The root that {@link flattenGlbObjects} listed `entries` below, or undefined while the GLB loads. */
export const rootOfEntries = (entries: readonly GlbObjectEntry[]): THREE.Object3D | undefined =>
  listOrigins(entries).root;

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
  listOrigins(out).root = root;
  return Object.freeze(out);
});

export interface GlbRow {
  path: string;
  kind: 'node' | 'skeleton' | 'boneAttachment' | 'bone' | 'part';
  entry: GlbObjectEntry;
  object: THREE.Object3D;
  transform: THREE.Object3D | null;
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
  const root = rootOfEntries(entries);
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
    if (object && isUnderGodotSkeleton(object)) meshes.set(gltfNode, object);
  }
  for (const { path, kind, gltfNode } of scene) {
    if (kind === 'animationPlayer') continue;
    const frame = frames.get(path);
    const entry = frame?.entry ?? nodes.get(path);
    if (!entry) continue;
    const object = frame?.host ?? meshes.get(gltfNode) ?? entry.object;
    // BoneAttachment3D takes the pose of its bone (bone_attachment_3d.cpp:311).
    const transform = frame ? (kind === 'skeleton' ? frame.group : null) : entry.object;
    rows.push({ path, kind, entry, object, transform });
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
    rows.push({ path, kind: joint ? 'bone' : 'part', entry, object, transform: null });
  }
  return rows;
}

type NodeRow = GlbRow & { kind: GodotNodeKind };
type GodotNodeKind = 'node' | 'skeleton' | 'boneAttachment';

/** @canonical The row of an instanced GLB at a path below it */
export const glbRowAt = firstWith((row: GlbRow) => row.path);

export const isNodeRow = (row: GlbRow): row is NodeRow => row.kind !== 'bone' && row.kind !== 'part';

const isPrimitive = ({ object }: GlbRow) => 'isMesh' in object || 'isLine' in object || 'isPoints' in object;

const partsOf = perObject((rows: readonly GlbRow[]): ReadonlyMap<string, readonly GlbPart[]> => {
  const partsAt = new Map<string, GlbPart[]>([[SCENE_ROOT_PATH, []]]);
  for (const row of rows) {
    const parts: GlbPart[] = [];
    partsAt.set(row.path, parts);
    if (row.kind !== 'bone' && !(row.kind === 'part' && isPrimitive(row))) continue;
    const type = row.kind === 'bone' ? 'GLBBone' : 'GLBMesh';
    partsAt.get(parentPathOf(row.path) ?? SCENE_ROOT_PATH)?.push({ name: nodeNameOf(row.path), type, parts });
  }
  return partsAt;
});

/**
 * The primitives and the bones of a GLB by the path of the node or the bone that holds them.
 *
 * @param instanceChildren the nodes the instance adds, whose names no part takes
 */
export function glbParts(
  root: THREE.Object3D,
  instanceChildren: readonly LiveNode[]
): ReadonlyMap<string, readonly GlbPart[]> {
  return partsOf(glbRows(flattenGlbObjects(root), instanceChildren));
}

/**
 * @canonical Seat the nodes an instance adds below imported nodes, each at its `index=`
 *
 * @param childrenAt the children of an imported node by path, or undefined where the import has none
 */
export function seatAttached<T>(
  attached: readonly LiveNode[],
  childrenAt: (path: string) => (T | LiveNode)[] | undefined
): void {
  for (const node of attached) {
    const siblings = childrenAt(node.glbTargetPath ?? node.instanceSubPath!);
    if (siblings) insertAtIndex(siblings, node);
  }
}

/** The Godot children of each path of a GLB. The AnimationPlayer has no object, so no row lists it. */
export function glbChildren(
  entries: readonly GlbObjectEntry[],
  instanceChildren: readonly LiveNode[],
  attached: readonly LiveNode[]
): ReadonlyMap<string, readonly (NodeRow | LiveNode)[]> {
  const top: (NodeRow | LiveNode)[] = [];
  const children = new Map<string, (NodeRow | LiveNode)[]>([[SCENE_ROOT_PATH, top]]);
  for (const row of glbRows(entries, instanceChildren).filter(isNodeRow)) {
    (children.get(parentPathOf(row.path) ?? SCENE_ROOT_PATH) ?? top).push(row);
    children.set(row.path, []);
  }
  const root = rootOfEntries(entries);
  const player = root && importedPlayerPath(root);
  if (player) children.set(player, []);
  seatAttached(attached, (path) => children.get(path));
  return children;
}
