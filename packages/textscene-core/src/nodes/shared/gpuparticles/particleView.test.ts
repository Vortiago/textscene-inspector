import * as THREE from 'three';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { ShadowCastingSetting } from '../../../godot/rendering/rendering';
import { fireSceneRender, fireSceneRenderEnd } from '../../../r3f/testing/fireSceneRender';
import { manualCameraAt } from '../../../r3f/testing/renderScene';
import { CulledInstance } from '../../../r3f/visibilityRange/culledInstance';
import { boxPlacement } from '../../../r3f/visibilityRange/placements';
import { registerVisibilityInstance } from '../../../r3f/visibilityRange/visibilityScene';
import { observeCanvasEmitter, observeSpatialEmitter, ParticleView } from './particleView';

const BOX = { position: { x: -1, y: -1, z: -1 }, size: { x: 2, y: 2, z: 2 } };
const RECT = { x: 0, y: 0, width: 10, height: 10 };

function emitter() {
  const scene = new THREE.Scene();
  const parent = new THREE.Group();
  const draw = { current: new THREE.Group() };
  scene.add(parent);
  parent.add(draw.current);
  const view = new ParticleView();
  function render(camera: THREE.Camera) {
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    fireSceneRender(scene, camera);
    fireSceneRenderEnd(scene, camera);
  }
  return { scene, view, parent, draw, render };
}

function spatial(castShadow: number = ShadowCastingSetting.ON) {
  const test = emitter();
  const { scene, view, parent, draw } = test;
  const instance = new CulledInstance();
  instance.hasBase = true;
  instance.placement = boxPlacement({ current: parent }, BOX);
  onTestFinished(registerVisibilityInstance(scene, instance));
  const stop = observeSpatialEmitter(scene, { instance, view, draw, layers: 2, castShadow });
  onTestFinished(stop);
  const camera = manualCameraAt({ x: 0, y: 0, z: 5 });
  return { ...test, camera, instance, stop };
}

describe('spatial particle requests', () => {
  it('combines cameras, keeps a request through a later miss and consumes it just once', () => {
    const { view, camera, render, instance, stop } = spatial();
    const back = manualCameraAt({ x: 0, y: 0, z: 5 });
    back.rotation.y += Math.PI;
    const start = vi.fn();
    view.onFirstRequest = start;
    render(camera);
    render(camera);
    render(back);
    expect(start).toHaveBeenCalledOnce();
    expect(instance.isOccluded).toBe(true);
    expect([view.take(), view.take()]).toEqual([true, false]);
    render(back);
    expect(view.take()).toBe(false);
    render(camera);
    expect([view.take(), instance.isOccluded]).toEqual([true, false]);
    stop();
    render(camera);
    expect(view.take()).toBe(false);
  });

  it('uses the live transform, custom bounds and ancestor visibility', () => {
    const { camera, instance, view, parent, render } = spatial();
    parent.position.x = 100;
    render(camera);
    expect(view.take()).toBe(false);
    instance.customAabb = { ...BOX, position: { ...BOX.position, x: -101 } };
    render(camera);
    expect(view.take()).toBe(true);
    parent.visible = false;
    render(camera);
    expect(view.take()).toBe(false);
  });

  it('respects the camera mask and skips a shadows-only emitter', () => {
    const { camera, view, render } = spatial();
    camera.userData.cullMask = 1;
    render(camera);
    expect(view.take()).toBe(false);
    camera.userData.cullMask = 2;
    render(camera);
    expect(view.take()).toBe(true);
    const shadows = spatial(ShadowCastingSetting.SHADOWS_ONLY);
    shadows.render(camera);
    expect(shadows.view.take()).toBe(false);
  });

  it('hides even the shadow of an inactive run, and restores a restarted draw', () => {
    const { camera, view, draw, render } = spatial();
    const run = { inactive: true, setEmitting: vi.fn() };
    view.run = run;
    render(camera);
    expect(draw.current.visible).toBe(false);
    expect(view.take()).toBe(false);
    view.isSubEmitter = true;
    render(camera);
    expect(view.take()).toBe(true);
    expect(draw.current.visible).toBe(false);
    run.inactive = false;
    render(camera);
    expect(draw.current.visible).toBe(true);
  });
});

describe('canvas particle requests', () => {
  it('includes the Y-down edge, never hides children and comes back after a camera pan', () => {
    const { scene, view, parent, draw, render } = emitter();
    const camera = new THREE.OrthographicCamera(0, 100, 0, -100, 0, 10);
    const child = new THREE.Group();
    parent.add(child);
    onTestFinished(observeCanvasEmitter(scene, view, draw, { ...RECT, y: 101 }));
    render(camera);
    expect([view.take(), draw.current.visible, parent.visible, child.visible]).toEqual([
      false,
      false,
      true,
      true,
    ]);
    camera.position.y = -1;
    render(camera);
    expect([view.take(), draw.current.visible]).toEqual([true, true]);
    parent.visible = false;
    render(camera);
    expect(view.take()).toBe(false);
  });

  it('tests the enclosing rectangle after a rotation and a scale', () => {
    const { scene, view, parent, draw, render } = emitter();
    const camera = new THREE.OrthographicCamera(0, 100, 0, -100, 0, 10);
    onTestFinished(observeCanvasEmitter(scene, view, draw, RECT));
    parent.position.set(-15, -30, 0);
    parent.rotation.z = Math.PI / 2;
    render(camera);
    expect(view.take()).toBe(false);
    parent.scale.y = 2;
    render(camera);
    expect(view.take()).toBe(true);
    view.run = { inactive: true, setEmitting: vi.fn() };
    render(camera);
    expect(draw.current.visible).toBe(false);
  });
});
