import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { appendSurfaceLods, surfaceLods } from './surfaceLods';

function quads(vertexCount: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3));
  geometry.setIndex([0, 2, 1, 1, 2, 3]);
  return geometry;
}

describe('appendSurfaceLods', () => {
  it("writes each LOD after the full surface in three's winding, and keeps the draw to the full one", () => {
    const geometry = quads(4);

    appendSurfaceLods(geometry, [[{ edgeLength: 0.5, indices: [0, 1, 2] }]], [0]);

    expect(Array.from(geometry.index!.array)).toEqual([0, 2, 1, 1, 2, 3, 0, 2, 1]);
    expect(surfaceLods(geometry)).toEqual([[{ edgeLength: 0.5, start: 6, count: 3 }]]);
    expect(geometry.drawRange).toEqual({ start: 0, count: 6 });
  });

  it("offsets each surface's LOD by its first vertex", () => {
    const geometry = quads(8);

    appendSurfaceLods(geometry, [[], [{ edgeLength: 1, indices: [0, 1, 2] }]], [0, 4]);

    expect(Array.from(geometry.index!.array).slice(6)).toEqual([4, 6, 5]);
  });

  it('holds 32-bit indices past 65535 vertices', () => {
    const geometry = quads(70000);

    appendSurfaceLods(geometry, [[{ edgeLength: 1, indices: [0, 1, 2] }]], [0]);

    expect(geometry.index!.array).toBeInstanceOf(Uint32Array);
  });

  it('refuses a geometry with no index', () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));

    expect(() => appendSurfaceLods(geometry, [], [])).toThrow(/indexed geometry/);
  });
});

describe('surfaceLods', () => {
  it('is undefined for a geometry with no LODs', () => {
    expect(surfaceLods(quads(4))).toBeUndefined();
  });
});
