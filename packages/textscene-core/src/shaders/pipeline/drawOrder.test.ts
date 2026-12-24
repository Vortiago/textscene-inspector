import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { drawOrderOf, drawOrderUserData, drawPriority } from './drawOrder';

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

describe('drawPriority', () => {
  const order = (priority: number) => ({ priority, shaderRank: 0, materialRank: 0 });

  it("adds a sprite's render order to its material's priority", () => {
    expect(drawPriority(2, order(3))).toBe(5);
  });

  it("is the material's priority for a draw of render order 0", () => {
    expect(drawPriority(0, order(-4))).toBe(-4);
  });

  it('keeps a negative render order below priority 0', () => {
    expect(drawPriority(-128, order(0))).toBe(-128);
  });
});
