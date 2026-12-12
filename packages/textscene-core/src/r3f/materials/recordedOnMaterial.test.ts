import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { recordedUniform } from './recordedOnMaterial';

describe('recordedUniform', () => {
  it('reads the value the material records at each read, so a later record needs no new uniform', () => {
    const material = new THREE.MeshBasicMaterial({ userData: { scale: 0.5 } });
    const uniform = recordedUniform(material, 'scale', 1);
    material.userData = { scale: 2 };
    expect(uniform.value).toBe(2);
  });

  it('keeps a recorded zero, which is a real value (edge case)', () => {
    const material = new THREE.MeshBasicMaterial({ userData: { scale: 0 } });
    expect(recordedUniform(material, 'scale', 1).value).toBe(0);
  });

  it('falls back for a material that records nothing (error case)', () => {
    expect(recordedUniform(new THREE.MeshBasicMaterial(), 'scale', 1).value).toBe(1);
  });
});
