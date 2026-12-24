import * as THREE from 'three';
import type { Transform3D } from '../../../godot/math/transform3d';
import { placedMeshFrame, setPlacedMeshCorrection } from '../../../resources/formats/glb/skinnedMeshSpace';
import { applyOuterLayer, declaredPoses, type OuterLayer } from '../../animation/declaredPose';
import { setMatrixFromTransform3D } from '../../nodeTreeTransforms';

/** Lays a correction outside the local of a node, in the space it stands in. Undefined takes it off. */
type Corrector = (correction: Transform3D | undefined) => void;

export function correctorOf(target: THREE.Object3D): Corrector {
  return placedMeshFrame(target) ? skinnedMeshCorrector(target) : objectCorrector(target);
}

function objectCorrector(target: THREE.Object3D): Corrector {
  const matrix = new THREE.Matrix4();
  const layer: OuterLayer = {
    inner: target.updateMatrix,
    updateMatrix(this: THREE.Object3D) {
      layer.inner.call(this);
      this.matrix.premultiply(matrix);
    },
  };
  return (correction) => {
    if (correction) setMatrixFromTransform3D(matrix, correction);
    applyOuterLayer(target, declaredPoses.get(target)!, correction && layer);
  };
}

/** Each reader of the pose of a skinned mesh takes the correction from its placement, not from a layer. */
function skinnedMeshCorrector(target: THREE.Object3D): Corrector {
  const matrix = new THREE.Matrix4();
  return (correction) => {
    if (correction) setMatrixFromTransform3D(matrix, correction);
    setPlacedMeshCorrection(target, correction ? matrix : null);
    target.updateMatrix();
  };
}
