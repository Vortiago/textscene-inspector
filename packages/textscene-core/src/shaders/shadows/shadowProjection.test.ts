import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ParaboloidCamera } from './positional/paraboloidCamera.js';
import { updateShadowProjection } from './shadowProjection.js';

function expectLensChange(camera: THREE.PerspectiveCamera | THREE.OrthographicCamera): void {
  const expected = camera.clone();
  expected.updateProjectionMatrix();
  expect(camera.projectionMatrix.equals(expected.projectionMatrix)).toBe(false);
  updateShadowProjection(camera);
  expect(camera.projectionMatrix.equals(expected.projectionMatrix)).toBe(true);
  expect(camera.projectionMatrixInverse.equals(expected.projectionMatrixInverse)).toBe(true);
}

describe('updateShadowProjection', () => {
  it('rebuilds a paraboloid projection only when its range changes', () => {
    const camera = new ParaboloidCamera();
    const updates = vi.spyOn(camera, 'updateProjectionMatrix');
    updateShadowProjection(camera);
    updateShadowProjection(camera);
    expect(updates).toHaveBeenCalledTimes(1);
    const first = camera.projectionMatrix.clone();
    camera.far *= 2;
    updateShadowProjection(camera);
    expect(camera.projectionMatrix.equals(first)).toBe(false);
  });

  it.each([new THREE.PerspectiveCamera(), new THREE.OrthographicCamera()])(
    'tracks in-place view offsets and disabling the view on camera %#',
    (camera) => {
      camera.setViewOffset(100, 200, 1, 1, 20, 20);
      const updates = vi.spyOn(camera, 'updateProjectionMatrix');
      updateShadowProjection(camera);
      updateShadowProjection(camera);
      expect(updates).toHaveBeenCalledTimes(1);
      camera.view!.offsetX++;
      expectLensChange(camera);
      camera.view!.enabled = false;
      expectLensChange(camera);
    }
  );

  it.each(['zoom', 'near', 'far', 'fov', 'aspect', 'filmGauge', 'filmOffset'] as const)(
    'tracks a change to perspective %s alone',
    (key) => {
      const camera = new THREE.PerspectiveCamera();
      camera.filmOffset = 1;
      updateShadowProjection(camera);
      camera[key] += 0.25;
      expectLensChange(camera);
    }
  );

  it.each(['zoom', 'near', 'far', 'left', 'right', 'bottom', 'top'] as const)(
    'tracks a change to orthographic %s alone',
    (key) => {
      const camera = new THREE.OrthographicCamera();
      updateShadowProjection(camera);
      camera[key] += 0.25;
      expectLensChange(camera);
    }
  );

  it('repairs a projection another draw changed without changing the lens', () => {
    const camera = new THREE.PerspectiveCamera();
    updateShadowProjection(camera);
    const projection = camera.projectionMatrix.clone();
    camera.projectionMatrix.identity();
    updateShadowProjection(camera);
    expect(camera.projectionMatrix.equals(projection)).toBe(true);
  });
});
