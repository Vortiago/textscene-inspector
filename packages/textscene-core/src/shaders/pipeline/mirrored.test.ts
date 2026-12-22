import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { isMirrored } from './mirrored';

function scaledBy(x: number, y: number, z: number): THREE.Object3D {
  const object = new THREE.Object3D();
  object.scale.set(x, y, z);
  object.updateMatrixWorld();
  return object;
}

describe('isMirrored', () => {
  it('mirrors an object whose scale turns one axis over', () => {
    expect(isMirrored(scaledBy(-1, 1, 1))).toBe(true);
  });

  it('leaves an object posed without a flip as it is', () => {
    expect(isMirrored(scaledBy(2, 3, 4))).toBe(false);
  });

  it('leaves two flipped axes unmirrored, as they make a turn', () => {
    expect(isMirrored(scaledBy(-1, -1, 1))).toBe(false);
  });
});
