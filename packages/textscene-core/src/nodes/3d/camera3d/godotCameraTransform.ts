import type * as THREE from 'three';
import { basisIsOrthonormal, basisOfMatrix4, basisOrthonormalized } from '../../../godot/math/basis.js';

/**
 * `Camera3D::_get_adjusted_camera_transform` (camera_3d.cpp:253-258) on a world matrix. False: unchanged.
 * @perFrame
 */
export function adjustCameraTransform(world: THREE.Matrix4, hOffset: number, vOffset: number): boolean {
  const basis = basisOfMatrix4(world);
  if (hOffset === 0 && vOffset === 0 && basisIsOrthonormal(basis)) return false;
  const n = basisOrthonormalized(basis);
  const e = world.elements;
  world.set(
    n[0],
    n[1],
    n[2],
    e[12]! + n[0] * hOffset + n[1] * vOffset,
    n[3],
    n[4],
    n[5],
    e[13]! + n[3] * hOffset + n[4] * vOffset,
    n[6],
    n[7],
    n[8],
    e[14]! + n[6] * hOffset + n[7] * vOffset,
    0,
    0,
    0,
    1
  );
  return true;
}
