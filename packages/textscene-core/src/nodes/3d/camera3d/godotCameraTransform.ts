import type * as THREE from 'three';
import { basisIsOrthonormal, basisOfMatrix4, basisOrthonormalized } from '../../../godot/math/basis.js';

/** `Camera3D::_get_adjusted_camera_transform` (camera_3d.cpp:253-258) on a world matrix. False: unchanged. */
export function adjustCameraTransform(world: THREE.Matrix4, hOffset: number, vOffset: number): boolean {
  const basis = basisOfMatrix4(world);
  if (hOffset === 0 && vOffset === 0 && basisIsOrthonormal(basis)) return false;
  const [xx, yx, zx, xy, yy, zy, xz, yz, zz] = basisOrthonormalized(basis);
  const e = world.elements;
  world.set(
    xx,
    yx,
    zx,
    e[12]! + xx * hOffset + yx * vOffset,
    xy,
    yy,
    zy,
    e[13]! + xy * hOffset + yy * vOffset,
    xz,
    yz,
    zz,
    e[14]! + xz * hOffset + yz * vOffset,
    0,
    0,
    0,
    1
  );
  return true;
}
