import * as THREE from 'three';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { ShadowCastingSetting } from '../../../godot/rendering/rendering';
import { fireSceneRender, fireSceneRenderEnd } from '../../../r3f/testing/fireSceneRender';
import { manualCameraAt } from '../../../r3f/testing/renderScene';
import { CulledInstance } from '../../../r3f/visibilityRange/culledInstance';
import { boxPlacement } from '../../../r3f/visibilityRange/placements';
import { registerVisibilityInstance } from '../../../r3f/visibilityRange/visibilityScene';
import { observeCanvasEmitter, observeSpatialEmitter, ParticleView } from './particleView';
import { setCameraCullMask } from '../../../r3f/visualLayers';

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
  instance.layers = 2;
  instance.placement = boxPlacement({ current: parent }, BOX);
  onTestFinished(registerVisibilityInstance(scene, instance));
  const stop = observeSpatialEmitter(scene, { instance, view, draw, castShadow, emitting: true });
  onTestFinished(stop);
  const camera = manualCameraAt({ x: 0, y: 0, z: 5 });
  return { ...test, camera, instance, stop };
}

describe('spatial particle requests', () => {
  it('defers an unseen parent once and starts it when another camera sees it', async () => {
    const { view, render, camera } = spatial();
    const defer = vi.fn();
    const start = vi.fn();
    view.onCulledParent = defer;
    view.onFirstRequest = start;
    setCameraCullMask(camera, 1);
    render(camera);
    render(camera);
    await Promise.resolve();
    expect(defer).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
    expect(view.take()).toBe(false);
    setCameraCullMask(camera, 2);
    render(camera);
    expect(start).toHaveBeenCalledOnce();
    expect(view.take()).toBe(true);
  });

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

  it('respects the camera mask', () => {
    const { camera, view, render } = spatial();
    setCameraCullMask(camera, 1);
    render(camera);
    expect(view.take()).toBe(false);
    setCameraCullMask(camera, 2);
    render(camera);
    expect(view.take()).toBe(true);
  });

  it('requests a shadows-only pose once on showing the node, never from a camera', () => {
    const { camera, view, parent, draw, render } = spatial(ShadowCastingSetting.SHADOWS_ONLY);
    const start = vi.fn();
    view.onFirstRequest = start;
    render(camera);
    expect(start).not.toHaveBeenCalled();
    expect(view.take()).toBe(false);
    parent.visible = false;
    render(camera);
    expect(view.take()).toBe(false);
    parent.visible = true;
    render(camera);
    expect(start).toHaveBeenCalledOnce();
    expect(view.take()).toBe(true);
    view.run = { inactive: false, setEmitting: vi.fn() };
    render(camera);
    expect(view.take()).toBe(false);
    expect(draw.current.visible).toBe(true);
    parent.visible = false;
    render(camera);
    parent.visible = true;
    render(camera);
    expect([view.take(), view.take()]).toEqual([true, false]);
  });

  it('keeps a show request until compilation finishes and ignores changes of bounds', () => {
    const { camera, instance, view, parent, render } = spatial(ShadowCastingSetting.SHADOWS_ONLY);
    parent.visible = false;
    render(camera);
    parent.visible = true;
    render(camera);
    const start = vi.fn();
    view.onFirstRequest = start;
    render(camera);
    expect(start).toHaveBeenCalledOnce();
    expect(view.take()).toBe(true);
    view.run = { inactive: false, setEmitting: vi.fn() };
    instance.customAabb = { ...BOX, size: { x: 0, y: 0, z: 0 } };
    render(camera);
    instance.customAabb = null;
    render(camera);
    expect(view.take()).toBe(false);
  });

  it('does not wake an inactive run when a hidden ancestor reappears', () => {
    const { camera, view, parent, render } = spatial(ShadowCastingSetting.SHADOWS_ONLY);
    view.run = { inactive: true, setEmitting: vi.fn() };
    parent.visible = false;
    render(camera);
    parent.visible = true;
    render(camera);
    expect(view.take()).toBe(false);
  });

  it('holds a pose for a live shadow edit but drops it on a new parse of the scene', () => {
    const { camera, view, scene, draw, instance, stop, render } = spatial();
    view.run = { inactive: false, setEmitting: vi.fn() };
    render(camera);
    stop();
    onTestFinished(
      observeSpatialEmitter(scene, {
        instance,
        view,
        draw,
        castShadow: ShadowCastingSetting.SHADOWS_ONLY,
        emitting: true,
      })
    );
    render(camera);
    expect(draw.current.visible).toBe(true);
    view.resetRequests();
    render(camera);
    expect([draw.current.visible, view.take()]).toEqual([false, false]);
  });

  it('discards a show notification that arrived while emission was disabled', () => {
    const view = new ParticleView();
    view.observeTreeVisibility(false, false);
    view.observeTreeVisibility(true, false);
    const start = vi.fn();
    view.onFirstRequest = start;
    view.observeTreeVisibility(true, true);
    expect(start).not.toHaveBeenCalled();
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
  it('starts an offscreen parent once without advancing it or drawing its own pixels', () => {
    const { scene, view, parent, draw, render } = emitter();
    const camera = new THREE.OrthographicCamera(0, 100, 0, -100, 0, 10);
    const start = vi.fn();
    view.isParent = true;
    view.onFirstRequest = start;
    onTestFinished(observeCanvasEmitter(scene, view, draw, { ...RECT, x: 120 }, parent));
    render(camera);
    render(camera);
    expect(start).toHaveBeenCalledOnce();
    expect([view.take(), draw.current.visible]).toEqual([false, false]);
    camera.position.x = 50;
    render(camera);
    expect([view.take(), draw.current.visible]).toEqual([true, true]);
    expect(start).toHaveBeenCalledOnce();
  });

  it('waits for the parent to be shown even when the viewport masks its own layer', async () => {
    const { scene, view, parent, render } = emitter();
    const camera = new THREE.OrthographicCamera(0, 100, 0, -100, 0, 10);
    const start = vi.fn();
    const defer = vi.fn();
    view.isParent = true;
    view.onFirstRequest = start;
    view.onCulledParent = defer;
    onTestFinished(observeCanvasEmitter(scene, view, { current: null }, RECT, parent));
    parent.visible = false;
    render(camera);
    await Promise.resolve();
    expect(defer).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
    parent.visible = true;
    render(camera);
    expect(start).toHaveBeenCalledOnce();
    expect(view.take()).toBe(false);
  });

  it('includes the Y-down edge, never hides children and comes back after a camera pan', () => {
    const { scene, view, parent, draw, render } = emitter();
    const camera = new THREE.OrthographicCamera(0, 100, 0, -100, 0, 10);
    const child = new THREE.Group();
    parent.add(child);
    onTestFinished(observeCanvasEmitter(scene, view, draw, { ...RECT, y: 101 }, parent));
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
    onTestFinished(observeCanvasEmitter(scene, view, draw, RECT, parent));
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
