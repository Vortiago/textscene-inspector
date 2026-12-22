import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { expect, it, onTestFinished } from 'vitest';
import { ProjectedObjects } from '../../shaders/pipeline/projectedObjects.js';
import { CaptureRenderer } from '../testing/CaptureRenderer.js';
import { renderProbeFace3D, renderScene3D } from './renderScene3D.js';

async function setup() {
  const captured = { current: null as THREE.WebGLRenderer | null };
  const root = await ReactThreeTestRenderer.create(<CaptureRenderer captured={captured} />);
  onTestFinished(() => root.unmount());
  const group = new THREE.Group();
  const scene = new THREE.Scene().add(group);
  const camera = new THREE.PerspectiveCamera();
  return { renderer: captured.current!, camera, scene, group };
}

it('draws the viewport and cube face in their own row orientations with live transforms', async () => {
  const { renderer, camera, scene, group } = await setup();
  const projection = camera.projectionMatrix.clone();
  const projectedY: number[] = [];
  scene.onBeforeRender = (_gl, _scene, view) => {
    projectedY.push(new THREE.Vector3(0, 1, -3).applyMatrix4(view.projectionMatrix).y);
  };
  group.position.x = 3;
  renderScene3D(renderer, scene, camera);
  expect(group.matrixWorld.elements[12]).toBe(3);
  group.position.x = 5;
  renderProbeFace3D(renderer, scene, camera);
  expect(group.matrixWorld.elements[12]).toBe(5);
  expect(projectedY[0]).toBeLessThan(0);
  expect(projectedY[1]).toBeGreaterThan(0);
  expect(camera.projectionMatrix).toEqual(projection);
  expect(scene.matrixWorldAutoUpdate).toBe(true);
});

it('restores native updates, projection and view ownership even on a failed draw', async () => {
  const { renderer, camera, scene } = await setup();
  const projection = camera.projectionMatrix.clone();
  scene.onBeforeRender = () => {
    throw new Error('draw failed');
  };
  expect(() => renderScene3D(renderer, scene, camera)).toThrow('draw failed');
  expect(() => renderProbeFace3D(renderer, scene, camera)).toThrow('draw failed');
  expect(camera.projectionMatrix).toEqual(projection);
  expect(scene.matrixWorldAutoUpdate).toBe(true);
  expect(ProjectedObjects.forScene(scene)).toBeNull();
});

it('respects a host that supplies its own world matrices for both draws', async () => {
  const { renderer, camera, scene, group } = await setup();
  group.position.x = 3;
  scene.updateMatrixWorld();
  scene.matrixWorldAutoUpdate = false;
  group.position.x = 7;
  renderProbeFace3D(renderer, scene, camera);
  renderScene3D(renderer, scene, camera);
  expect(scene.matrixWorldAutoUpdate).toBe(false);
  expect(group.matrixWorld.elements[12]).toBe(3);
});
