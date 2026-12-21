/**
 * Registers the `visible` property of each node and frame of a GLB with the AnimatedValue registry
 * (ADR-0016), under each Godot path below the instancing node. The player pushes a sampled
 * `visible` track there, and the hook returns the values it holds: a node by its object, and a
 * Skeleton3D or BoneAttachment3D by its path below the GLB root, since its value governs every
 * object below it and combines with the value of each.
 */

import { useMemo } from 'react';
import type * as THREE from 'three';
import {
  animatedValueKey,
  useAnimatedValueRegistry,
  withPushedVisible,
} from '../../contexts/AnimatedValueContext';
import { usePushedFold } from '../../contexts/pushStore';
import type { GlbObjectEntry } from './glbHierarchy';
import { pathUnder } from '../../../utils/nodePath';
import { indexGlbPaths } from './glbPathLookup';

/** Keyed by the object of a node, or by the frame's path below the GLB root. */
export type AnimatedVisible = ReadonlyMap<THREE.Object3D | string, boolean>;

interface VisibleTarget {
  /** The Godot path the player pushes under. */
  path: string;
  key: THREE.Object3D | string;
}

/** Each Godot path of the GLB a pushed `visible` can name. A mesh and its placeholder have separate paths. */
function visibleTargets(entries: readonly GlbObjectEntry[], rootPath: string): VisibleTarget[] {
  const { nodes, frames } = indexGlbPaths(entries);
  return [
    ...Array.from(nodes, ([path, entry]) => ({ path: pathUnder(rootPath, path), key: entry.object })),
    ...Array.from(frames.keys(), (path) => ({ path: pathUnder(rootPath, path), key: path })),
  ];
}

/**
 * The `visible` values the player holds for the nodes and frames of the GLB.
 *
 * @canonical A `visible` value track on a node of an instanced GLB
 */
export function useAnimatedGlbVisibility(
  entries: readonly GlbObjectEntry[],
  rootPath: string | null
): AnimatedVisible {
  // One empty map per set of targets: new objects at the same paths subscribe again and replay what is held.
  const { targets, none } = useMemo(
    () => ({
      targets: new Map(
        rootPath === null
          ? []
          : visibleTargets(entries, rootPath).map(({ path, key }) => [animatedValueKey(path, 'visible'), key])
      ),
      none: new Map() as AnimatedVisible,
    }),
    [entries, rootPath]
  );
  return usePushedFold(
    useAnimatedValueRegistry(),
    [...targets.keys()],
    (values: AnimatedVisible, storeKey, value: readonly number[] | null) => {
      const key = targets.get(storeKey);
      return key === undefined ? values : withPushedVisible(values, key, value);
    },
    none
  );
}
