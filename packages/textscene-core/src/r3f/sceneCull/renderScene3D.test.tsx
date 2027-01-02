import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { expect, it, onTestFinished } from 'vitest';
import { ProjectedObjects } from '../../shaders/pipeline/projectedObjects.js';
import { profiledWindow, timingsOf } from '../frameProfile/frameProfile.testkit.js';
import { CaptureRenderer } from '../testing/CaptureRenderer.js';
import { renderProbeFace3D, renderScene3D, sceneTransformRevision } from './renderScene3D.js';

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

it.each(['onBeforeRender', 'onAfterRender'] as const)(
  'keeps one viewport cull through a raw %s draw',
  async (hook) => {
    const { renderer, camera, scene } = await setup();
    const inset = new THREE.PerspectiveCamera();
    inset.layers.set(1);
    const main = new THREE.Mesh();
    const other = new THREE.Mesh();
    main.frustumCulled = other.frustumCulled = false;
    other.layers.set(1);
    scene.add(main, other);
    scene.onBeforeRender = (gl, _scene, view) => {
      if (view === camera && hook === 'onBeforeRender') gl.render(scene, inset);
    };
    scene.onAfterRender = (gl, _scene, view) => {
      if (view !== camera) return;
      if (hook === 'onAfterRender') gl.render(scene, inset);
      expect(ProjectedObjects.forView(scene, camera)?.objects).toEqual([main]);
    };
    const stats = profiledWindow(
      renderer,
      () => performance.now(),
      () => renderScene3D(renderer, scene, camera)
    );
    expect(timingsOf(stats).steps.find((step) => step.step === 'Camera cull')?.runsPerFrame).toBe(1);
  }
);

it('shares one pose revision across cameras and probe faces in the same world', async () => {
  const { renderer, camera, scene, group } = await setup();
  renderScene3D(renderer, scene, camera);
  const before = sceneTransformRevision(scene);
  const other = new THREE.Scene();
  const otherPose = sceneTransformRevision(other);
  group.position.y = 2;
  renderProbeFace3D(renderer, scene, new THREE.PerspectiveCamera());
  const moved = sceneTransformRevision(scene);
  expect(moved).toBeGreaterThan(before);
  renderScene3D(renderer, scene, camera);
  expect(sceneTransformRevision(scene)).toBe(moved);
  expect(sceneTransformRevision(other)).toBe(otherPose);
});

it('records a removal even when every remaining matrix stays put', async () => {
  const { renderer, camera, scene, group } = await setup();
  renderScene3D(renderer, scene, camera);
  const before = sceneTransformRevision(scene);
  group.removeFromParent();
  renderScene3D(renderer, scene, camera);
  expect(sceneTransformRevision(scene)).toBeGreaterThan(before);
});

it('restores native updates, projection and view ownership even on a failed draw', async () => {
  const { renderer, camera, scene, group } = await setup();
  const projection = camera.projectionMatrix.clone();
  const before = scene.onBeforeRender;
  const fail = () => {
    throw new Error('draw failed');
  };
  scene.onBeforeRender = fail;
  expect(() => renderScene3D(renderer, scene, camera)).toThrow('draw failed');
  expect(() => renderProbeFace3D(renderer, scene, camera)).toThrow('draw failed');
  expect(scene.onBeforeRender).toBe(fail);
  expect(camera.projectionMatrix).toEqual(projection);
  expect(scene.matrixWorldAutoUpdate).toBe(true);
  expect(ProjectedObjects.forScene(scene)).toBeNull();
  const failedPose = sceneTransformRevision(scene);
  scene.onBeforeRender = before;
  group.position.x = 5;
  renderScene3D(renderer, scene, camera);
  expect(sceneTransformRevision(scene)).toBeGreaterThan(failedPose);
  expect(group.matrixWorld.elements[12]).toBe(5);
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
