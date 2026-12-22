import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { appendSurfaceLods, fullIndexCount, keepSurfaceLods, surfaceLods } from './surfaceLods';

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

describe('fullIndexCount', () => {
  it('counts the full surfaces before the LODs', () => {
    const geometry = quads(4);

    appendSurfaceLods(geometry, [[{ edgeLength: 1, indices: [0, 1, 2] }]], [0]);

    expect(fullIndexCount(geometry)).toBe(6);
  });

  it('counts every index of a geometry with no LODs', () => {
    expect(fullIndexCount(quads(4))).toBe(6);
  });

  it('counts none for a geometry with no index (edge case)', () => {
    expect(fullIndexCount(new THREE.BufferGeometry())).toBe(0);
  });
});

describe('keepSurfaceLods', () => {
  it("keeps only the named surface's LODs, as the first table", () => {
    const geometry = quads(8);
    appendSurfaceLods(geometry, [[], [{ edgeLength: 1, indices: [0, 1, 2] }]], [0, 4]);

    keepSurfaceLods(geometry, 1);

    expect(surfaceLods(geometry)).toEqual([[{ edgeLength: 1, start: 6, count: 3 }]]);
  });

  it('drops the LODs when the surface has none in the table (edge case)', () => {
    const geometry = quads(4);
    appendSurfaceLods(geometry, [[{ edgeLength: 1, indices: [0, 1, 2] }]], [0]);

    keepSurfaceLods(geometry, 3);

    expect(surfaceLods(geometry)).toBeUndefined();
  });

  it('leaves a geometry with no LODs without any', () => {
    const geometry = quads(4);

    keepSurfaceLods(geometry, 0);

    expect(surfaceLods(geometry)).toBeUndefined();
  });

  it('keeps the empty table of a surface that has no LODs while others do', () => {
    const geometry = quads(8);
    appendSurfaceLods(geometry, [[], [{ edgeLength: 1, indices: [0, 1, 2] }]], [0, 4]);

    keepSurfaceLods(geometry, 0);

    expect(surfaceLods(geometry)).toEqual([[]]);
  });
});
