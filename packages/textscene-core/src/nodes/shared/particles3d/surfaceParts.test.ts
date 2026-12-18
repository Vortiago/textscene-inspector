import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { surfaceParts } from './surfaceParts';
import { sharedInstances } from '../../../r3f/meshes/sharedInstances';
import { appendSurfaceLods, surfaceLods } from '../../../resources/meshes/surfaceLods';

const FIRST = { path: 'res://a.tres' } as never;
const SECOND = { path: 'res://b.tres' } as never;

function twoSurfaces(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(18), 3));
  geometry.addGroup(0, 3, 0);
  geometry.addGroup(3, 3, 1);
  return geometry;
}

describe('surfaceParts', () => {
  it("gives each surface's part that surface's LODs alone", () => {
    const geometry = twoSurfaces();
    geometry.setIndex([0, 1, 2, 3, 4, 5]);
    const lod = (edgeLength: number) => ({ edgeLength, indices: [0, 1, 2] });
    appendSurfaceLods(geometry, [[lod(1)], [lod(2)]], [0, 3]);

    const parts = surfaceParts({ geometry, materials: [FIRST, SECOND] });

    expect(parts.map((part) => surfaceLods(part.geometry)?.[0]?.[0]?.edgeLength)).toEqual([1, 2]);
  });

  it('keeps a part of one surface as it is', () => {
    const part = { geometry: new THREE.BufferGeometry(), materials: [FIRST] };

    expect(surfaceParts(part)).toEqual([part]);
  });

  it('gives each surface of a part its own part, its range and its material', () => {
    const geometry = twoSurfaces();

    const parts = surfaceParts({ geometry, materials: [FIRST, SECOND], surfaceIndices: [4, 7] });

    expect(parts.map((part) => part.materials)).toEqual([[FIRST], [SECOND]]);
    expect(parts.map((part) => part.surfaceIndices)).toEqual([[4], [7]]);
    expect(parts.map((part) => part.geometry.drawRange)).toEqual([
      { start: 0, count: 3 },
      { start: 3, count: 3 },
    ]);
  });

  it("shares the whole geometry's attributes and index, which only its instanced draws upload", () => {
    const geometry = twoSurfaces();
    geometry.setIndex([0, 1, 2, 3, 4, 5]);

    const [first] = surfaceParts({ geometry, materials: [FIRST, SECOND] });

    expect(first!.geometry.getAttribute('position')).toBe(geometry.getAttribute('position'));
    expect(first!.geometry.index).toBe(geometry.index);
  });

  it("pairs each surface's material and index by the group's material slot", () => {
    const geometry = new THREE.BufferGeometry();
    geometry.addGroup(0, 3, 1);
    geometry.addGroup(3, 3, 0);

    const parts = surfaceParts({ geometry, materials: [FIRST, SECOND], surfaceIndices: [4, 7] });

    expect(parts.map((part) => [part.materials[0], part.surfaceIndices![0]])).toEqual([
      [SECOND, 7],
      [FIRST, 4],
    ]);
  });

  it("keeps a surface's range on the instanced geometry that draws it", () => {
    const [, second] = surfaceParts({ geometry: twoSurfaces(), materials: [FIRST, SECOND] });

    expect(sharedInstances(second!.geometry, 4).drawRange).toEqual({ start: 3, count: 3 });
  });

  it('numbers each surface by its group when the part names no surface indices', () => {
    const parts = surfaceParts({ geometry: twoSurfaces(), materials: [FIRST, SECOND] });

    expect(parts.map((part) => part.surfaceIndices)).toEqual([[0], [1]]);
  });
});
