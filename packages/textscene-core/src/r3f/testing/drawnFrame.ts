import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { WorldTransforms } from '../sceneCull/worldTransforms';

const transformsOf = perObject((root: THREE.Object3D) => new WorldTransforms(root as THREE.Scene));

/** Updates the world matrices below `root` as each drawn frame does: only what changed since the last. */
export function updateAsDrawnFrame(root: THREE.Object3D): void {
  transformsOf(root).update();
}
