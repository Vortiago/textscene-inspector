/**
 * The global transform of a Node3D of the Live scene tree, read from the transforms of the nodes on
 * the way down to it, so it holds across an instance border.
 */

import * as THREE from 'three';
import type { TscnNode } from '../parser/types.js';
import { parentPathOf } from '../utils/nodePath.js';
import {
  affineInverseTransform3D,
  identityTransform3D,
  type Transform3D,
} from '../godot/math/transform3d.js';
import { descendsFromClass } from '../godot/classdb/classBaseTypes.js';
import type { LiveTree } from './liveSceneTree.js';
import { NO_PATCHES, patchedNode, type NodePatch, type PatchLookup } from './nodePatch.js';
import { globalMatrix3D, matrixToTransform3D, stepIntoNode3D } from './nodeTreeTransforms.js';

/**
 * The global transform of the Node3D at the live path `path`, or null where the path names no node
 * or a node that is not a Node3D. `placed` holds what a pass has moved so far, which the walk reads
 * in place of the node's own transform.
 */
export function liveGlobalTransform3D(
  tree: LiveTree,
  path: string,
  placed: PatchLookup = NO_PATCHES
): Transform3D | null {
  return globalOfNodes(path, nodesOnTheWayTo(tree, path, placed));
}

/** The global transforms a scene pass reads more than once, each walked once over `placed`. */
export interface PassGlobals {
  /** The global transform at `path`, the identity where it names no Node3D. */
  globalAt(path: string): Transform3D;
  inverseGlobalAt(path: string): Transform3D;
  /** Reads `path` again after `placed` moved it. No node below it may have been read. */
  forget(path: string): void;
}

/**
 * A path keeps the global its first read gives, so `placed` must not move a path once read.
 * @canonical Global transforms a scene pass reads more than once
 */
export function passGlobals(tree: LiveTree, placed: PatchLookup): PassGlobals {
  const matrices = new Map<string, THREE.Matrix4>();
  const globals = new Map<string, Transform3D>();
  const inverses = new Map<string, Transform3D>();
  // A node composes from its parent, so many nodes below one cost one product each.
  const matrixAt = (path: string): THREE.Matrix4 => {
    let matrix = matrices.get(path);
    if (matrix) return matrix;
    const parentPath = parentPathOf(path);
    matrix = parentPath === null ? new THREE.Matrix4() : matrixAt(parentPath).clone();
    const node = tree.at(path)?.step.node;
    if (node) stepIntoNode3D(matrix, patchedNode(node as TscnNode, placed.get(path)));
    matrices.set(path, matrix);
    return matrix;
  };
  const globalAt = (path: string): Transform3D => {
    let global = globals.get(path);
    if (!global) {
      const isNode3D = descendsFromClass(tree.at(path)?.step.node.type ?? '', 'Node3D');
      globals.set(path, (global = isNode3D ? matrixToTransform3D(matrixAt(path)) : identityTransform3D()));
    }
    return global;
  };
  return {
    globalAt,
    forget(path) {
      for (const read of [matrices, globals, inverses]) read.delete(path);
    },
    inverseGlobalAt(path) {
      let inverse = inverses.get(path);
      if (!inverse) inverses.set(path, (inverse = affineInverseTransform3D(globalAt(path))));
      return inverse;
    },
  };
}

function globalOfNodes(path: string, nodes: Map<string, TscnNode>) {
  const target = nodes.get(path);
  return target && descendsFromClass(target.type, 'Node3D')
    ? matrixToTransform3D(globalMatrix3D(path, nodes))
    : null;
}

// A clip holds its ancestor nodes and reads only their current placement on each skeleton update.
export function bindLiveGlobalTransform3D(tree: LiveTree, path: string) {
  const authored = nodesOnTheWayTo(tree, path, NO_PATCHES);
  const nodes = new Map(authored);
  const last = new Map<string, NodePatch | undefined>();
  let global = globalOfNodes(path, nodes);
  return (placed: PatchLookup) => {
    let changed = false;
    for (const [prefix, node] of authored) {
      const patch = placed.get(prefix);
      if (last.get(prefix) === patch) continue;
      last.set(prefix, patch);
      nodes.set(prefix, patchedNode(node, patch));
      changed = true;
    }
    if (changed) global = globalOfNodes(path, nodes);
    return global;
  };
}

/** The node at each prefix of `path`, by prefix, each with the patch `placed` holds for it. */
export function nodesOnTheWayTo(tree: LiveTree, path: string, placed: PatchLookup): Map<string, TscnNode> {
  const nodes = new Map<string, TscnNode>();
  let prefix = '';
  for (const name of path.split('/')) {
    prefix = prefix ? `${prefix}/${name}` : name;
    const node = tree.at(prefix)?.step.node;
    if (node) nodes.set(prefix, patchedNode(node as TscnNode, placed.get(prefix)));
  }
  return nodes;
}
