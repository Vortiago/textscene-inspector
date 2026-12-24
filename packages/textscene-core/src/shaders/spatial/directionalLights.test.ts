import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  directionalAtlasSideOf,
  hasDirectionalSoftShadowAngle,
  type DirectionalLight,
} from './directionalLights.js';

/** A light that only `hasDirectionalSoftShadowAngle` reads: its shadow's angle, or no shadow. */
const sun = (softShadowAngle?: number) =>
  (softShadowAngle === undefined ? {} : { shadow: { softShadowAngle } }) as unknown as DirectionalLight;

describe('hasDirectionalSoftShadowAngle', () => {
  it('holds when one shadow of the render has an angle', () => {
    expect(hasDirectionalSoftShadowAngle([sun(0), sun(0.2)])).toBe(true);
  });

  it('fails when every shadow has angle 0', () => {
    expect(hasDirectionalSoftShadowAngle([sun(0), sun(0)])).toBe(false);
  });

  it('fails for lights with no shadow, or none at all (edge case)', () => {
    expect([hasDirectionalSoftShadowAngle([sun()]), hasDirectionalSoftShadowAngle([])]).toEqual([
      false,
      false,
    ]);
  });
});

describe('directionalAtlasSideOf', () => {
  const atlasOf = (colour: THREE.Texture) => ({ depth: new THREE.DepthTexture(1, 1), colour });

  it("reads the side from the atlas's colour", () => {
    expect(directionalAtlasSideOf(atlasOf(new THREE.WebGLRenderTarget(1024, 1024).texture))).toBe(1024);
  });

  it("is Godot's 4096 for a scene without an atlas (edge case)", () => {
    expect(directionalAtlasSideOf(undefined)).toBe(4096);
  });

  it("is Godot's 4096 for a colour without an image (error case)", () => {
    expect(directionalAtlasSideOf(atlasOf(new THREE.Texture()))).toBe(4096);
  });
});
