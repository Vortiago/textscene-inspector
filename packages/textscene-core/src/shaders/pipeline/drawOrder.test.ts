import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { drawOrderOf, drawOrderUserData } from './drawOrder';

describe('drawOrderOf', () => {
  it('reads the priority and the ranks a material records for itself', () => {
    const order = { priority: -3, shaderRank: 2, materialRank: 5 };
    const material = new THREE.MeshBasicMaterial({ userData: drawOrderUserData(order) });

    expect(drawOrderOf(material)).toEqual(order);
  });

  it('is priority 0 and no ranks for a material that records nothing', () => {
    expect(drawOrderOf(new THREE.MeshBasicMaterial())).toEqual({
      priority: 0,
      shaderRank: 0,
      materialRank: 0,
    });
  });
});
