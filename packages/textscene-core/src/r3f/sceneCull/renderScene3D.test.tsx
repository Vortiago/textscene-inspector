import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { ProjectedObjects } from '../../shaders/pipeline/projectedObjects.js';
import { CaptureRenderer } from '../testing/CaptureRenderer.js';
import { renderProbeFace3D, renderScene3D } from './renderScene3D.js';

it('restores native updates, projection and view ownership even on a failed draw', async () => {
  const captured = { current: null as THREE.WebGLRenderer | null };
  const root = await ReactThreeTestRenderer.create(<CaptureRenderer captured={captured} />);
  try {
    const renderer = captured.current!;
    const camera = new THREE.PerspectiveCamera();
    const projection = camera.projectionMatrix.clone();
    const group = new THREE.Group();
    const scene = new THREE.Scene().add(group);
    group.position.x = 3;
    const projectedY: number[] = [];
    scene.onBeforeRender = (_gl, _scene, view) => {
      projectedY.push(new THREE.Vector3(0, 1, -3).applyMatrix4(view.projectionMatrix).y);
    };
    renderScene3D(renderer, scene, camera);
    renderProbeFace3D(renderer, scene, camera);
    expect(projectedY[0]).toBeLessThan(0);
    expect(projectedY[1]).toBeGreaterThan(0);
    expect(camera.projectionMatrix).toEqual(projection);
    expect(group.matrixWorld.elements[12]).toBe(3);
    expect(scene.matrixWorldAutoUpdate).toBe(true);
    scene.onBeforeRender = () => {
      throw new Error('draw failed');
    };
    expect(() => renderScene3D(renderer, scene, camera)).toThrow('draw failed');
    expect(() => renderProbeFace3D(renderer, scene, camera)).toThrow('draw failed');
    expect(camera.projectionMatrix).toEqual(projection);
    expect(scene.matrixWorldAutoUpdate).toBe(true);
    expect(ProjectedObjects.forScene(scene)).toBeNull();
    scene.matrixWorldAutoUpdate = false;
    scene.onBeforeRender = THREE.Scene.prototype.onBeforeRender;
    group.position.x = 7;
    renderProbeFace3D(renderer, scene, camera);
    expect(scene.matrixWorldAutoUpdate).toBe(false);
    expect(group.matrixWorld.elements[12]).toBe(3);
  } finally {
    await root.unmount();
  }
});
