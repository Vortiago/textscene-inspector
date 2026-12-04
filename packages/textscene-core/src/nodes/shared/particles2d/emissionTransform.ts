import { useLayoutEffect, useState } from 'react';
import type * as THREE from 'three';
import {
  TRANSFORM2D_IDENTITY,
  equalTransform2D,
  type Transform2DColumns,
} from '../../../godot/math/transform2d.js';
import { transform2DFromThreeMatrix } from '../../../r3f/node2dTransform';
import { useCanvasFrame } from '../../../r3f/canvasFrame';
import type { TscnNode } from '../../../parser/types';

/** The identity while `container` is not in the tree, and always for a `local_coords` emitter. */
export function useEmissionTransform(
  container: THREE.Object3D | null,
  localCoords: boolean,
  parsed: TscnNode
): Transform2DColumns {
  return useCanvasTransform(localCoords ? null : container, parsed) ?? TRANSFORM2D_IDENTITY;
}

/** `get_global_transform` in Godot pixels, null off the tree; sampled again for each parse of the node. */
export function useCanvasTransform(
  container: THREE.Object3D | null,
  parsed: TscnNode
): Transform2DColumns | null {
  const frame = useCanvasFrame();
  const [transform, setTransform] = useState<Transform2DColumns | null>(null);
  useLayoutEffect(() => {
    const next = container && canvasTransform(container, frame);
    setTransform((published) => (sameTransform(published, next) ? published : next));
  }, [container, frame, parsed]);
  return transform;
}

function sameTransform(p: Transform2DColumns | null, q: Transform2DColumns | null): boolean {
  return p === q || (p !== null && q !== null && equalTransform2D(p, q));
}

/** `object`'s transform in the canvas `frame` carries into the world, or in the world for none. */
function canvasTransform(object: THREE.Object3D, frame: THREE.Object3D | null): Transform2DColumns {
  // A layout pass runs before the renderer's own `updateMatrixWorld`, so
  // the ancestors' matrices are refreshed rather than trusted.
  object.updateWorldMatrix(true, false);
  const inCanvas = frame
    ? frame.matrixWorld.clone().invert().multiply(object.matrixWorld)
    : object.matrixWorld;
  // The 2D subtree renders conjugated, so the matrix maps back through the flip.
  return transform2DFromThreeMatrix(inCanvas);
}
