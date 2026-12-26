import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ParaboloidCamera } from './positional/paraboloidCamera.js';
import { updateShadowProjection } from './shadowProjection.js';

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
    'tracks in-place lens and view offsets on camera %#',
    (camera) => {
      const updates = vi.spyOn(camera, 'updateProjectionMatrix');
      camera.setViewOffset(100, 200, 1, 1, 20, 20);
      updateShadowProjection(camera);
      const baseline = updates.mock.calls.length;
      const first = camera.projectionMatrix.clone();
      updateShadowProjection(camera);
      expect(updates).toHaveBeenCalledTimes(baseline);
      camera.view!.offsetX++;
      updateShadowProjection(camera);
      expect(camera.projectionMatrix.equals(first)).toBe(false);
      camera.view!.enabled = false;
      camera.zoom = 1.2;
      updateShadowProjection(camera);
      const expected = camera.clone();
      expected.updateProjectionMatrix();
      expect(camera.projectionMatrix.equals(expected.projectionMatrix)).toBe(true);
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
