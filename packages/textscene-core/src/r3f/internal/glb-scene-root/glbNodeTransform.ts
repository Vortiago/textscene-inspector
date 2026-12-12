import * as THREE from 'three';
import type { NodeTransform } from '../../nodeTransform';
import { composeOntoRest } from '../../../resources/formats/glb/boneRest';
import { godotBoneContentBase } from '../../../resources/formats/glb/godotNodes';

export function writeNodeTransform(target: THREE.Object3D, transform: NodeTransform): void {
  const { position, rotation, scale } = transform;
  const base = godotBoneContentBase(target);
  if (base) {
    const local = {
      position: new THREE.Vector3(...position),
      quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
      scale: new THREE.Vector3(...scale),
    };
    composeOntoRest(base, local, target);
  } else {
    target.position.set(...position);
    target.rotation.set(...rotation);
    target.scale.set(...scale);
    // A skinned mesh below a Skeleton3D has an `updateMatrix` of its own, which a shear leaves in place.
    if (transform.updateMatrix && !Object.hasOwn(target, 'updateMatrix')) {
      target.updateMatrix = transform.updateMatrix;
    }
  }
  target.updateMatrix();
}
