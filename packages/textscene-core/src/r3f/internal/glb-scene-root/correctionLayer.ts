import * as THREE from 'three';
import type { Transform3D } from '../../../godot/math/transform3d';
import {
  leavePlacedMeshSpace,
  placedMeshFrame,
  setPlacedMeshSpace,
} from '../../../resources/formats/glb/skinnedMeshSpace';
import type { OuterLayer } from '../../animation/declaredPose';
import { setMatrixFromTransform3D } from '../../nodeTreeTransforms';

/** The layer that draws an object through a correction, in the space its own transform stands in. */
interface CorrectionLayer {
  readonly layer: OuterLayer;
  /** Undefined gives a skinned mesh its skeleton space back. */
  set(correction: Transform3D | undefined): void;
}

export function correctionLayer(target: THREE.Object3D): CorrectionLayer {
  const frame = placedMeshFrame(target);
  return frame ? skeletonSpaceLayer(target, frame) : parentSpaceLayer(target);
}

function parentSpaceLayer(target: THREE.Object3D): CorrectionLayer {
  const matrix = new THREE.Matrix4();
  const layer: OuterLayer = {
    inner: target.updateMatrix,
    updateMatrix(this: THREE.Object3D) {
      layer.inner.call(this);
      this.matrix.premultiply(matrix);
    },
  };
  return {
    layer,
    set(correction) {
      if (correction) setMatrixFromTransform3D(matrix, correction);
    },
  };
}

/** The matrix of a skinned mesh also undoes its frame, so the correction moves the space it stands in. */
function skeletonSpaceLayer(target: THREE.Object3D, frame: THREE.Object3D): CorrectionLayer {
  const space = new THREE.Object3D();
  space.matrixAutoUpdate = false;
  // The parent alone, not `add`: the space composes below the frame, and no walk of the scene meets it.
  space.parent = frame;
  const layer: OuterLayer = {
    inner: target.updateMatrix,
    updateMatrix(this: THREE.Object3D) {
      space.matrixWorldNeedsUpdate = true;
      space.updateWorldMatrix(true, false);
      layer.inner.call(this);
    },
  };
  return {
    layer,
    set(correction) {
      if (!correction) return leavePlacedMeshSpace(target, space);
      setPlacedMeshSpace(target, space);
      setMatrixFromTransform3D(space.matrix, correction);
    },
  };
}
