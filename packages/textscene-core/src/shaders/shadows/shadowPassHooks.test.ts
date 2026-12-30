import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { drawnCasterMask, setShadowPassHooks, shadowPassHooks } from './shadowPassHooks.js';

describe('the plain shadow pass hooks', () => {
  it('draw nothing into the atlas for a caster with no depth variant, which Godot never draws', () => {
    const depth = shadowPassHooks().depthMaterial('sun');
    expect([depth.colorWrite, depth.depthWrite]).toEqual([false, false]);
  });
});

describe('drawnCasterMask', () => {
  const plainHooks = shadowPassHooks();
  afterEach(() => setShadowPassHooks(plainHooks));
  const view = new THREE.Camera();

  it('keeps the layers of the light that the camera draws', () => {
    setShadowPassHooks({ ...plainHooks, cameraMask: () => 3 });
    expect(drawnCasterMask(view, 6)).toBe(2);
  });

  it('takes every layer of the camera for a light that declares no caster mask', () => {
    setShadowPassHooks({ ...plainHooks, cameraMask: () => 5 });
    expect(drawnCasterMask(view)).toBe(5);
  });

  it('draws no caster for a camera that shows no layer', () => {
    setShadowPassHooks({ ...plainHooks, cameraMask: () => 0 });
    expect(drawnCasterMask(view, 6)).toBe(0);
  });

  it('keeps the mask of the light in a host with no camera mask (edge case)', () => {
    expect(drawnCasterMask(view, 6)).toBe(6);
  });
});
