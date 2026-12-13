import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SphereColumns } from './sphereCoverage.js';

function view() {
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 100);
  return { camera, width: 127, height: 128, tiles: 4, rows: 4, size: 32 };
}

describe('SphereColumns', () => {
  it('uses the same columns for different camera poses with the same projection', () => {
    const columns = new SphereColumns();
    const first = columns.forView(view());
    const moved = view();
    moved.camera.position.z = -5;
    moved.camera.rotateY(0.2);
    moved.camera.updateMatrixWorld();
    expect(columns.forView(moved)).toBe(first);
  });

  it('reads an in-place projection edit and a resize within one tile count', () => {
    const columns = new SphereColumns();
    const current = view();
    const initial = columns.forView(current);
    current.camera.setViewOffset(256, 256, 2, 1, 127, 128);
    const shifted = columns.forView(current);
    expect(shifted).not.toEqual(initial);
    expect(shifted).toEqual(new SphereColumns().forView(current));
    current.width++;
    expect(columns.forView(current)).not.toEqual(shifted);
    expect(columns.forView(current)).toEqual(new SphereColumns().forView(current));
  });

  it('distinguishes orthographic rectangles from perspective cones even with equal inverse matrices', () => {
    const columns = new SphereColumns();
    const current = view();
    const initial = columns.forView(current);
    const camera = new THREE.OrthographicCamera();
    camera.projectionMatrixInverse.copy(current.camera.projectionMatrixInverse);
    const orthogonal = { ...current, camera };
    expect(columns.forView(orthogonal)).not.toEqual(initial);
    expect(columns.forView(current)).toEqual(initial);
  });
});
