import { createContext, useCallback, useContext } from 'react';
import type * as THREE from 'three';
import { drawAtNodePose, type PosedLeaf } from './extraDrawPose';
import { NO_RAYCAST } from '../../shaders/pipeline/noRaycast';
import { setDrawPlace, type DrawPlace } from '../../shaders/pipeline/drawPlace';

/** The pose a leaf's extra draws keep, or null where no node billboard or `fixed_size` moves the surface. */
export const NodePoseContext = createContext<PosedLeaf | null>(null);
NodePoseContext.displayName = 'NodePoseContext';

/** An extra draw's `ref`: its place, and the node pose it holds until the draw or the pose changes. */
export function useExtraDrawRef(place: DrawPlace): (object: THREE.Object3D | null) => void | (() => void) {
  const nodePose = useContext(NodePoseContext);
  return useCallback(
    (object) => {
      setDrawPlace(object, place);
      return object && nodePose ? drawAtNodePose(object, nodePose) : undefined;
    },
    [nodePose, place]
  );
}

/**
 * No picking, as the surface's own draw is the node's body, and the shadows the surface receives.
 * @canonical The object settings of an extra draw
 */
export function extraDrawProps() {
  return { raycast: NO_RAYCAST, receiveShadow: true };
}
