import { extend } from '@react-three/fiber';
import * as THREE from 'three';

/** A group whose `matrix` prop is its whole local transform. */
class FixedMatrixGroupObject extends THREE.Group {
  override updateMatrix(): void {
    markWorldStale(this);
  }
}

/** An Object3D whose `matrix` prop is its whole local transform: no Group, so it resets no `groupOrder`. */
class FixedMatrixObject3DObject extends THREE.Object3D {
  override updateMatrix(): void {
    markWorldStale(this);
  }
}

// With `matrixAutoUpdate` off nothing sets the flag, and `updateWorldMatrix` keeps a stale world.
function markWorldStale(object: THREE.Object3D): void {
  object.matrixWorldNeedsUpdate = true;
}

/** An element, not a `<primitive>`, so R3F sets `matrix` on it. */
export const FixedMatrixGroup = extend(FixedMatrixGroupObject);

/** An element, not a `<primitive>`, so R3F sets `matrix` on it. */
export const FixedMatrixObject3D = extend(FixedMatrixObject3DObject);
