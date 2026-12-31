import { overlayPropertyWrites } from '../../../parser/overridePropertyWrites.js';
import { isLight } from '../../../shaders/shadows/isLight.js';
import * as THREE from 'three';
import type { TscnNode } from '../../../parser/types';
import type { LiveNode } from '../../../resources/liveNode';
import type { Node3DProperties } from '../../../nodes/base/node3d/types';
import { resetAuthoredBlendShapes, writeAuthoredBlendShape } from '../../animation/authoredBlendShapes';
import { perObject } from '@textscene/utils/perObject';
import { visualLayersOf } from '../../visualLayers';
import { parseOptionalInt } from '../../../parser/valueParsers';
import {
  importedBlendShapeIndices,
  meshInstanceSurfaces,
  importedMeshInstance,
  stampMeshInstanceLayers,
} from '../../../resources/formats/glb/meshInstances';
import { importedPlayerPath } from '../../../resources/formats/glb/godotNodes';
import { fileFloatArgument } from '../../../godot/variant/variantParser.js';
import {
  BLEND_SHAPE_PROPERTY_PREFIX,
  renderedBlendShapeWeight,
} from '../../../godot/rendering/meshBlendShapes';
import { joinPath } from '../../../utils/nodePath';
import { flattenGlbObjects, GLB_ROOT_INDEX, rootOfEntries, type GlbObjectEntry } from './glbHierarchy.js';
import type { GlbFrameSeats } from './glbFrameSeats';
import { applyGlbSkeletonOverrides } from './glbFrameOverrides.js';
import { findGlbFrame, findGlbTarget, matchGlbNode } from './glbPathLookup.js';

/** The Godot path below the GLB root of the node an override names. */
export function glbOverridePath(override: TscnNode): string {
  return joinPath(override.instanceSubPath ?? '', override.name);
}

/** The GLB object an override names, or `undefined`, with a warning, when no object is the node it names. */
export function resolveGlbOverrideTarget(
  entries: readonly GlbObjectEntry[],
  override: TscnNode
): THREE.Object3D | undefined {
  return matchGlbNode(entries, glbOverridePath(override))?.object;
}

/**
 * Whether Godot wrote the override without `type=`. A typed node at a deep path is a new node
 * inside the instanced content, and applying its transform to the object its path resolves to is
 * destructive.
 */
export function isApplicableGlbOverride(override: TscnNode): boolean {
  return !override.instanceSubPath || override.overridesExistingNode === true;
}

/**
 * The Godot path of the GLB object a typed node of the instancing scene is added to: its parent
 * path, as Godot adds it (`packed_scene.cpp:157-165`, `:541`). Null for an override, which names
 * an existing node. Each caller resolves the path with its own lookup.
 */
function glbAttachPath(child: TscnNode): string | null {
  return isApplicableGlbOverride(child) ? null : child.instanceSubPath!;
}

/** A typed node of the instancing scene, and its place in the GLB. */
export interface GlbAttachment {
  node: LiveNode;
  /** The index of the entry that places the node, or {@link GLB_ROOT_INDEX} where the GLB root does. */
  target: number;
  parentPath: string;
  parentType: 'Node3D' | 'AnimationPlayer';
  /** What holds the node. A child of the AnimationPlayer has the GLB root here, and draws in the world. */
  host: THREE.Object3D;
}

/**
 * The nodes that {@link glbAttachPath} places in the GLB, in file order, and the rest without a warning.
 *
 * @canonical Where a node under a GLB instance attaches
 *   The scene tree and the viewport both call it.
 */
export function resolveGlbAttachments(
  entries: readonly GlbObjectEntry[],
  nodes: readonly LiveNode[]
): { attached: GlbAttachment[]; rest: LiveNode[] } {
  const attached: GlbAttachment[] = [];
  const rest: LiveNode[] = [];
  const root = rootOfEntries(entries);
  const playerPath = root ? importedPlayerPath(root) : null;
  for (const node of nodes) {
    const path = glbAttachPath(node);
    const target = path === null ? null : findGlbTarget(entries, path);
    if (target)
      attached.push({
        node,
        target: target.entry.index,
        parentPath: path!,
        parentType: 'Node3D',
        host: target.host,
      });
    else if (path !== null && path === playerPath)
      attached.push({
        node,
        target: GLB_ROOT_INDEX,
        parentPath: path,
        parentType: 'AnimationPlayer',
        host: root!,
      });
    else rest.push(node);
  }
  return { attached, rest };
}

// packed_scene.cpp:280-283
/** {@link resolveGlbAttachments} over the instancing node's `children`, with the property overrides apart. */
export function splitAttachedChildren(
  root: THREE.Object3D,
  children: readonly LiveNode[]
): { attached: LiveNode[]; rest: LiveNode[]; overrides: LiveNode[] } {
  const overrides = children.filter((child) => child.overridesExistingNode);
  const nodes = children.filter((child) => !child.overridesExistingNode);
  if (nodes.every(isApplicableGlbOverride)) return { attached: [], rest: nodes, overrides };
  const { attached, rest } = resolveGlbAttachments(flattenGlbObjects(root), nodes);
  return {
    attached: attached.map(({ node, parentPath }) => ({ ...node, glbTargetPath: parentPath })),
    rest,
    overrides,
  };
}

/** Each imported light and its property writes in scene order, reapplied from the clone on edits. */
export function glbLightOverrides(
  root: THREE.Object3D,
  entries: readonly GlbObjectEntry[],
  rootProperties: Readonly<Record<string, string>>,
  overrides: readonly TscnNode[]
): ReadonlyMap<THREE.Light, Readonly<Record<string, string>>> {
  const writes = new Map<THREE.Light, Readonly<Record<string, string>>>();
  if (isLight(root)) writes.set(root, rootProperties);
  for (const { object } of entries) {
    if (isLight(object)) writes.set(object, {});
  }
  if (!writes.size) return writes;
  for (const override of overrides) {
    if (!isApplicableGlbOverride(override) || findGlbFrame(entries, glbOverridePath(override))) continue;
    const target = resolveGlbOverrideTarget(entries, override);
    if (!target || !isLight(target)) continue;
    const held = writes.get(target);
    if (held) writes.set(target, overlayPropertyWrites(held, override.rawProperties));
  }
  return writes;
}

/** Lays the skeleton edits, layers and blend shapes of `overrides` over the clone `root`. */
export function applyGlbNodeOverrides(
  root: THREE.Object3D,
  overrides: readonly TscnNode[],
  entries: readonly GlbObjectEntry[] = flattenGlbObjects(root),
  rootProperties?: Readonly<Record<string, string>>,
  scene?: GlbFrameSeats,
  worldRoot: THREE.Object3D | null = null
): void {
  applyGlbSkeletonOverrides(root, entries, overrides, scene, worldRoot);
  resetAuthoredBlendShapes(root);
  resetToImportedLayers(root, entries);
  if (rootProperties) writeToInstance(root, root, rootProperties);
  for (const override of overrides) {
    if (!isApplicableGlbOverride(override)) continue;
    if (!findGlbFrame(entries, glbOverridePath(override))) applyToNode(root, entries, override);
  }
}

/** The layers an object has before the first override writes any. */
const importedLayersOf = perObject((object: THREE.Object3D) => visualLayersOf(object));

function resetToImportedLayers(root: THREE.Object3D, entries: readonly GlbObjectEntry[]): void {
  for (const object of [root, ...entries.map((entry) => entry.object)]) {
    const imported = importedLayersOf(object);
    if (visualLayersOf(object) !== imported) stampMeshInstanceLayers(object, imported);
  }
}

function applyToNode(root: THREE.Object3D, entries: readonly GlbObjectEntry[], override: TscnNode): void {
  // The lookup warns of a path that names nothing, so an override that only moves its node asks too.
  const movesNode = (override.properties as Node3DProperties).transform !== undefined;
  if (!movesNode && !writesInstance(override.rawProperties)) return;
  const target = resolveGlbOverrideTarget(entries, override);
  if (target) writeToInstance(root, target, override.rawProperties);
}

function writesInstance(properties: Readonly<Record<string, string>>): boolean {
  return layersIn(properties) !== undefined || blendShapeWeights(properties) !== undefined;
}

/** Writes the layers and blend shapes of `properties` to the instance that Godot imports `target` as. */
function writeToInstance(
  root: THREE.Object3D,
  target: THREE.Object3D,
  properties: Readonly<Record<string, string>>
): void {
  const mesh = importedMeshInstance(target);
  const layers = layersIn(properties);
  if (layers !== undefined) stampMeshInstanceLayers(mesh ?? target, layers);
  writeBlendShapes(root, mesh, blendShapeWeights(properties));
}

// An override node has no type, so `layers` lands in `rawProperties`.
const layersIn = (properties: Readonly<Record<string, string>>) =>
  parseOptionalInt(properties.layers, 'uint32');

type BlendShapeWeight = readonly [name: string, value: number];

function blendShapeWeights(properties: Readonly<Record<string, string>>): BlendShapeWeight[] | undefined {
  let weights: BlendShapeWeight[] | undefined;
  for (const name in properties) {
    if (!name.startsWith(BLEND_SHAPE_PROPERTY_PREFIX) || !Object.hasOwn(properties, name)) continue;
    const weight = fileFloatArgument(properties[name], 'firstVariantFloat32');
    if (weight !== undefined) (weights ??= []).push([name.slice(BLEND_SHAPE_PROPERTY_PREFIX.length), weight]);
  }
  return weights;
}

// mesh_instance_3d.cpp:51-67 and :168-173.
function writeBlendShapes(
  root: THREE.Object3D,
  mesh: THREE.Object3D | undefined,
  weights?: readonly BlendShapeWeight[]
): void {
  if (!mesh || !weights) return;
  const indices = importedBlendShapeIndices(mesh);
  if (!indices) return;

  const surfaces = meshInstanceSurfaces(mesh);
  for (const [name, weight] of weights) {
    if (!Object.hasOwn(indices, name)) continue;
    const index = indices[name]!;
    const renderedWeight = renderedBlendShapeWeight(weight);
    for (const surface of surfaces) {
      const influences = surface.morphTargetInfluences;
      if (influences) writeAuthoredBlendShape(root, influences, index, renderedWeight);
    }
  }
}
