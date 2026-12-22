import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { appendSurfaceLods } from '../../resources/meshes/surfaceLods';
import {
  countUncountedDraws,
  noteLodSaving,
  noteSkippedDraw,
  subtractUncountedDraws,
} from './uncountedDraws';
import type { DrawnSurfaces } from './drawnSurfaces';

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

/** A renderer stub that draws into `target`. */
function drawingInto(target: THREE.WebGLRenderTarget | null): THREE.WebGLRenderer {
  return { getRenderTarget: () => target } as THREE.WebGLRenderer;
}

/** The counts `subtractUncountedDraws` leaves of ten objects and a hundred primitives. */
function counted(): DrawnSurfaces {
  const counts = { objects: 10, primitives: 100 };
  subtractUncountedDraws(counts);
  return counts;
}

const LOD = { edgeLength: 1, start: 12, count: 3 };

describe('noteLodSaving', () => {
  it('leaves out the triangles each LOD leaves out of the counted scene', () => {
    const scene = new THREE.Scene();
    const geometry = twoSurfaces();

    countUncountedDraws(scene, null);
    noteLodSaving(drawingInto(null), scene, new THREE.Mesh(geometry), geometry, geometry.groups[0]!, LOD);

    expect(counted()).toEqual({ objects: 10, primitives: 99 });
  });

  it('leaves out nothing for another scene', () => {
    const geometry = twoSurfaces();

    countUncountedDraws(new THREE.Scene(), null);
    noteLodSaving(drawingInto(null), new THREE.Scene(), new THREE.Mesh(geometry), geometry, null, LOD);

    expect(counted()).toEqual({ objects: 10, primitives: 100 });
  });

  it('leaves out nothing for a pass into another target, such as a prepass', () => {
    const scene = new THREE.Scene();
    const geometry = twoSurfaces();
    const prepass = new THREE.WebGLRenderTarget(1, 1);

    countUncountedDraws(scene, null);
    noteLodSaving(drawingInto(prepass), scene, new THREE.Mesh(geometry), geometry, geometry.groups[0]!, LOD);

    expect(counted()).toEqual({ objects: 10, primitives: 100 });
  });
});

describe('noteSkippedDraw', () => {
  it('leaves out a surface of a scene other than the counted one', () => {
    const geometry = twoSurfaces();

    countUncountedDraws(new THREE.Scene(), null);
    noteSkippedDraw(drawingInto(null), new THREE.Scene(), new THREE.Mesh(geometry), geometry, null);

    expect(counted()).toEqual({ objects: 10, primitives: 100 });
  });

  it('leaves out nothing for a surface with no vertex', () => {
    const scene = new THREE.Scene();
    const geometry = twoSurfaces();

    countUncountedDraws(scene, null);
    noteSkippedDraw(drawingInto(null), scene, new THREE.Mesh(geometry), geometry, { start: 0, count: 0 });

    expect(counted()).toEqual({ objects: 10, primitives: 100 });
  });

  it('leaves the skipped surface and its triangles out of the counted scene', () => {
    const scene = new THREE.Scene();
    const geometry = twoSurfaces();

    countUncountedDraws(scene, null);
    noteSkippedDraw(drawingInto(null), scene, new THREE.Mesh(geometry), geometry, geometry.groups[1]!);

    expect(counted()).toEqual({ objects: 9, primitives: 98 });
  });

  it('leaves out nothing for a pass into another target', () => {
    const scene = new THREE.Scene();
    const geometry = twoSurfaces();

    countUncountedDraws(scene, null);
    noteSkippedDraw(
      drawingInto(new THREE.WebGLRenderTarget(1, 1)),
      scene,
      new THREE.Mesh(geometry),
      geometry,
      null
    );

    expect(counted()).toEqual({ objects: 10, primitives: 100 });
  });
});
