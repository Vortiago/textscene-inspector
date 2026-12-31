import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  casterWorldBox,
  CasterVolume,
  measuredCasterBox,
  PositionalCasterVolume,
  setCasterBounds,
  setShadowCameraMask,
  shadowCameraMask,
} from './casterVolume.js';

function surface(x = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry());
  mesh.onBeforeShadow = () => {};
  mesh.matrixWorld.makeTranslation(x, 0, 0);
  return mesh;
}

const volume = () => new CasterVolume().setFromProjectionMatrix(new THREE.Matrix4());

describe('setCasterBounds', () => {
  it('shares the current measurement between all draws of one instance', () => {
    const first = surface();
    const second = surface(4);
    second.onBeforeShadow = first.onBeforeShadow;
    const instance = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(5, 1, 1));
    setCasterBounds(first.onBeforeShadow, {
      bounds: { currentWorldBox: instance },
      worldBox: (out) => out.copy(instance),
    });
    expect(measuredCasterBox(first)).toBe(instance);
    expect(measuredCasterBox(second)).toBe(instance);
  });

  it('drops the previous view measurement when the instance bounds are invalidated', () => {
    const mesh = surface(4);
    const instance = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(5, 1, 1));
    const bounds: { currentWorldBox: THREE.Box3 | null; hasSurface: boolean } = {
      currentWorldBox: instance,
      hasSurface: true,
    };
    setCasterBounds(mesh.onBeforeShadow, { bounds, worldBox: (out) => out.copy(instance) });
    expect(measuredCasterBox(mesh)).toBe(instance);
    bounds.hasSurface = false;
    expect(measuredCasterBox(mesh)).toBe(false);
    bounds.currentWorldBox = null;
    expect(measuredCasterBox(mesh)).toBeNull();
    expect(volume().intersectsObject(mesh)).toBe(true);
  });

  it('tests the whole instance, even when the draw lies outside the split', () => {
    const mesh = surface(4);
    const instance = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(5, 1, 1));
    const split = volume();
    expect(split.intersectsObject(mesh)).toBe(false);
    setCasterBounds(mesh.onBeforeShadow, { worldBox: (out) => out.copy(instance) });
    expect(split.intersectsObject(mesh)).toBe(true);
    instance.translate(new THREE.Vector3(6, 0, 0));
    expect(split.intersectsObject(mesh)).toBe(false);
  });

  it('falls back to the draw for a missing or empty instance box (edge case)', () => {
    const visible = surface();
    const outside = surface(5);
    expect(measuredCasterBox(visible)).toBeNull();
    setCasterBounds(visible.onBeforeShadow, {});
    setCasterBounds(outside.onBeforeShadow, { worldBox: (out) => out.makeEmpty() });
    const split = volume();
    expect(split.intersectsObject(visible)).toBe(true);
    expect(split.intersectsObject(outside)).toBe(false);
    expect(measuredCasterBox(outside)).toBeNull();
  });

  it('keeps separate draw boxes when a shared instance supplies no bounds', () => {
    const first = surface();
    const second = surface(4);
    second.onBeforeShadow = first.onBeforeShadow;
    setCasterBounds(first.onBeforeShadow, { worldBox: (out) => out.makeEmpty() });
    const target = new THREE.Box3();
    expect(casterWorldBox(second, target)).toBe(false);
    expect(target.min.x).toBeCloseTo(3.5);
    const split = new CasterVolume({ pass: 1, slotsFor: (box) => (box.min.x < 1 ? 1 : 0) });
    split.setFromProjectionMatrix(new THREE.Matrix4());
    expect(split.intersectsObject(first)).toBe(true);
    expect(split.intersectsObject(second)).toBe(false);
  });

  it('applies the positional shadow caster mask to the draw layers', () => {
    const mesh = surface();
    const volume = new PositionalCasterVolume().setFromProjectionMatrix(new THREE.Matrix4());
    volume.mask = 2;
    expect(volume.intersectsObject(mesh)).toBe(false);
    mesh.layers.enable(1);
    expect(volume.intersectsObject(mesh)).toBe(true);
    volume.mask = 0;
    expect(volume.intersectsObject(mesh)).toBe(false);
  });

  it('shares the selection across splits of one pass and rechecks it after a move', () => {
    const mesh = surface();
    const instance = new THREE.Box3(new THREE.Vector3(2, 0, 0), new THREE.Vector3(3, 1, 1));
    const worldBox = vi.fn((out: THREE.Box3) => out.copy(instance));
    setCasterBounds(mesh.onBeforeShadow, { worldBox });
    const splits = { pass: 1, slotsFor: (box: THREE.Box3) => (box.min.x > 0 ? 1 : 2) };
    const near = new CasterVolume(splits, 1);
    const far = new CasterVolume(splits, 2);
    expect([near.intersectsObject(mesh), far.intersectsObject(mesh)]).toEqual([true, false]);
    expect(worldBox).toHaveBeenCalledTimes(1);
    instance.translate(new THREE.Vector3(-5, 0, 0));
    splits.pass++;
    expect([near.intersectsObject(mesh), far.intersectsObject(mesh)]).toEqual([false, true]);
    expect(worldBox).toHaveBeenCalledTimes(2);
  });
});

describe('the casters a shadow camera draws', () => {
  it('are on every layer until a pass sets them', () => {
    expect(shadowCameraMask(new THREE.OrthographicCamera())).toBe(0xffffffff);
  });

  it('follow the last mask set', () => {
    const camera = new THREE.PerspectiveCamera();
    setShadowCameraMask(camera, 6);
    setShadowCameraMask(camera, 2);
    expect(shadowCameraMask(camera)).toBe(2);
  });

  it('are none at a mask of 0 (edge case)', () => {
    const camera = new THREE.PerspectiveCamera();
    setShadowCameraMask(camera, 0);
    expect(shadowCameraMask(camera)).toBe(0);
  });

  it('leave the layers three tests as they are', () => {
    const camera = new THREE.PerspectiveCamera();
    setShadowCameraMask(camera, 2);
    expect(camera.layers.mask).toBe(1);
  });
});
