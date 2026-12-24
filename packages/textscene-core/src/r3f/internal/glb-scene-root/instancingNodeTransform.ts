/**
 * The node that instances a GLB is the GLB's root in Godot. A `transform` that node writes replaces
 * the root's own, and the node draws it, so the root sits at its parent's origin. A
 * `GODOT_single_root` GLB's root is its glTF node 0, which otherwise keeps that node's transform.
 */

import { useLayoutEffect } from 'react';
import * as THREE from 'three';
import type { TscnNode } from '../../../parser/types';
import { authorPose } from '../../animation/clipPlayback/movedTargets';
import { ownTransformOf } from './glbNodeTransform';

/** Places `object`, the GLB root. `applied` is new each time that the scene writes its overrides on it. */
export function useInstancingNodeTransform(
  object: THREE.Object3D | undefined,
  node: TscnNode,
  applied: object | undefined
): void {
  // A RemoteTransform3D writes the parsed transform without changing the authored properties.
  const writesTransform =
    node.properties.transform !== undefined || node.rawProperties.transform !== undefined;
  useLayoutEffect(() => {
    if (!object) return;
    // Read on each mount, before this effect or a clip moves the root.
    const own = ownTransformOf(object);
    const { position, quaternion, scale } = writesTransform ? AT_ORIGIN : own;
    object.position.copy(position);
    object.quaternion.copy(quaternion);
    object.scale.copy(scale);
    object.updateMatrix();
    authorPose(object);
  }, [object, writesTransform, applied]);
}

const AT_ORIGIN = new THREE.Object3D();
