import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { appendSurfaceLods } from '../../resources/meshes/surfaceLods';
import { drawnSurfaceLods } from './lodDraw';

/** Two quads as two surfaces, each with one LOD of one triangle. */
function twoSurfaces(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24), 3));
  geometry.setIndex([0, 2, 1, 1, 2, 3, 4, 6, 5, 5, 6, 7]);
  geometry.addGroup(0, 6, 0);
  geometry.addGroup(6, 6, 1);
  const lod = { edgeLength: 1, indices: [0, 1, 2] };
  appendSurfaceLods(geometry, [[lod], [lod]], [0, 4]);
  return geometry;
}

describe('drawnSurfaceLods', () => {
  it("gives the LODs of the group's own surface", () => {
    const geometry = twoSurfaces();

    expect(drawnSurfaceLods(geometry, geometry.groups[1]!)).toEqual([{ edgeLength: 1, start: 15, count: 3 }]);
  });

  it('gives none for a draw of several surfaces at once', () => {
    expect(drawnSurfaceLods(twoSurfaces(), null)).toBeUndefined();
  });

  it('gives none for a geometry with no LODs', () => {
    expect(drawnSurfaceLods(new THREE.BufferGeometry(), null)).toBeUndefined();
  });
});
