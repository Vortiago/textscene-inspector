import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MAX_DIRECTIONAL_LIGHTS } from '../../godot/rendering/lights/directionalShadow.js';
import { SUN } from './sceneFeatures.testkit.js';
import {
  directionalAtlasSideOf,
  hasDirectionalSoftShadowAngle,
  sunColour,
  type DirectionalLight,
} from './directionalLights.js';

describe('sunColour', () => {
  it('refreshes the same slot after a live colour edit', () => {
    const owner = {};
    const light = { ...SUN, color: SUN.color.clone() };
    const colour = sunColour(light, 0, owner);
    light.color.setRGB(1, 0.75, 0);
    expect(colour).toEqual(SUN.color);
    expect(sunColour(light, 0, owner)).toBe(colour);
    expect(colour).toEqual(new THREE.Color(1, 0.75, 0));
  });

  it('keeps the colour another material bound before the edit', () => {
    const light = { ...SUN, color: SUN.color.clone() };
    const first = sunColour(light, 0, {});
    light.color.setRGB(0, 1, 0);
    expect(sunColour(light, 0, {})).toEqual(new THREE.Color(0, 1, 0));
    expect(first).toEqual(SUN.color);
  });

  it('holds the first and last colours separately for one material', () => {
    const owner = {};
    const first = sunColour(SUN, 0, owner);
    const last = { ...SUN, color: new THREE.Color(0, 0, 0) };
    expect(sunColour(last, MAX_DIRECTIONAL_LIGHTS - 1, owner)).toEqual(last.color);
    expect(first).toEqual(SUN.color);
  });
});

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
