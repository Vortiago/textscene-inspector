import { useLayoutEffect, useState, type RefObject } from 'react';
import type * as THREE from 'three';
import { sameTransform3D, type Transform3D } from '../../../../godot/math/transform3d';
import type { TscnNode } from '../../../../parser/types';
import { realGlobalTransform3D } from '../../../../r3f/nodeTreeTransforms';
import { visibleInTree } from '../../../../r3f/visibleInTree';

/** The node's global transform, or null while it is hidden: a hidden collision is inactive (`renderer_scene_cull.cpp:1068`). */
export function useCollisionPlacement(
  nodeRef: RefObject<THREE.Object3D | null>,
  parsed: TscnNode
): Transform3D | null {
  const [transform, setTransform] = useState<Transform3D | null>(null);
  useLayoutEffect(() => {
    const node = nodeRef.current;
    if (!node) return;
    // A layout pass runs before the renderer's own `updateMatrixWorld`, so the ancestors refresh.
    node.updateWorldMatrix(true, false);
    const next = visibleInTree(node) ? realGlobalTransform3D(node) : null;
    setTransform((previous) => (previous && next && sameTransform3D(previous, next) ? previous : next));
  }, [nodeRef, parsed]);
  return transform;
}
