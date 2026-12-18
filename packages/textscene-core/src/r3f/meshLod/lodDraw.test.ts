import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { appendSurfaceLods } from '../../resources/meshes/surfaceLods';
import {
  countLodSavings,
  drawLod,
  drawnSurfaceLods,
  endLodSavings,
  noteLodSaving,
  restoreLodDraw,
} from './lodDraw';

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

describe('drawLod', () => {
  it('points the draw range and the group at the LOD until restoreLodDraw', () => {
    const geometry = twoSurfaces();
    const group = geometry.groups[0]!;

    drawLod(geometry, group, { edgeLength: 1, start: 12, count: 3 });
    const drawn = [geometry.drawRange.start, geometry.drawRange.count, group.start, group.count];
    restoreLodDraw();

    expect(drawn).toEqual([12, 3, 12, 3]);
    expect([geometry.drawRange.start, geometry.drawRange.count, group.start, group.count]).toEqual([
      0, 12, 0, 6,
    ]);
  });

  it('leaves the geometry alone when no LOD was drawn', () => {
    const geometry = twoSurfaces();

    restoreLodDraw();

    expect(geometry.drawRange).toEqual({ start: 0, count: 12 });
  });
});

describe('noteLodSaving', () => {
  /** A renderer stub that draws into `target`. */
  function drawingInto(target: THREE.WebGLRenderTarget | null): THREE.WebGLRenderer {
    return { getRenderTarget: () => target } as THREE.WebGLRenderer;
  }

  const LOD = { edgeLength: 1, start: 12, count: 3 };

  it('counts the triangles each LOD leaves out of the counted scene', () => {
    const scene = new THREE.Scene();
    const geometry = twoSurfaces();

    countLodSavings(scene, null);
    noteLodSaving(drawingInto(null), scene, new THREE.Mesh(geometry), geometry, geometry.groups[0]!, LOD);

    expect(endLodSavings()).toBe(1);
  });

  it('counts nothing for another scene', () => {
    const geometry = twoSurfaces();

    countLodSavings(new THREE.Scene(), null);
    noteLodSaving(drawingInto(null), new THREE.Scene(), new THREE.Mesh(geometry), geometry, null, LOD);

    expect(endLodSavings()).toBe(0);
  });

  it('counts nothing for a pass into another target, such as a prepass', () => {
    const scene = new THREE.Scene();
    const geometry = twoSurfaces();
    const prepass = new THREE.WebGLRenderTarget(1, 1);

    countLodSavings(scene, null);
    noteLodSaving(drawingInto(prepass), scene, new THREE.Mesh(geometry), geometry, geometry.groups[0]!, LOD);

    expect(endLodSavings()).toBe(0);
  });
});
