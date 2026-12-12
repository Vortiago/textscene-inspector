import * as THREE from 'three';

/** The three parts of a local transform. */
export interface LocalPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
}

const _local = new THREE.Matrix4();

/** @canonical A transform written to a node Godot makes a bone, composed onto its pose */
export function composeOntoRest(rest: THREE.Matrix4, local: LocalPose, out: LocalPose): LocalPose {
  _local.compose(local.position, local.quaternion, local.scale);
  _local.premultiply(rest).decompose(out.position, out.quaternion, out.scale);
  return out;
}
