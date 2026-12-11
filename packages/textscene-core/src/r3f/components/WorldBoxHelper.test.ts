import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { WorldBoxHelper } from './WorldBoxHelper';

const lines = new THREE.LineBasicMaterial({ color: 0x00ff00 });

describe('WorldBoxHelper', () => {
  it('draws with the material it is given', () => {
    expect(new WorldBoxHelper(new THREE.Object3D(), lines).material).toBe(lines);
  });

  it('keeps the shared material when disposed, so the next box reuses its program', () => {
    const helper = new WorldBoxHelper(new THREE.Object3D(), lines);
    const dispose = vi.spyOn(helper.material as THREE.Material, 'dispose');
    helper.dispose();
    expect(dispose).not.toHaveBeenCalled();
  });
});
