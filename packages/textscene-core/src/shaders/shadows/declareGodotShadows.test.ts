import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SHADOW_QUALITIES } from '../../godot/rendering/lights/softShadowKernel';
import { declarePositionalShadow, declareSunShadow } from './declareGodotShadows';
import { readDirectionalShadowDeclaration } from './directional/declaration';
import { readPositionalShadowDeclaration } from './positional/declaration';
import { spotShadowBias } from './shadowBias';
import type { PositionalShadowProperties } from './positional/godotShadowDeclaration';

const SPOT = { shadow_enabled: true, shadow_bias: 0.03, shadow_blur: 1 };
const SUN = { shadow_enabled: true, shadow_blur: 1 };

describe('declarePositionalShadow', () => {
  it("declares the quality's radius, which the row and the spot bias both scale by", () => {
    const spot = new THREE.SpotLight();
    declarePositionalShadow(spot, SPOT, SHADOW_QUALITIES[0]);

    expect(readPositionalShadowDeclaration(spot)?.qualityRadius).toBe(1);
    expect(spot.shadow.bias).toBe(spotShadowBias(SPOT, 1));
  });

  it("reads a spot's light_size through the published properties type (edge case)", () => {
    const properties: PositionalShadowProperties & { readonly shadow_enabled: boolean } = {
      ...SPOT,
      light_size: 0.5,
    };
    const spot = new THREE.SpotLight();
    declarePositionalShadow(spot, properties);

    expect(spot.shadow.bias).toBe(spotShadowBias(properties, 2));
    expect(spot.shadow.bias).not.toBe(spotShadowBias(SPOT, 2));
  });

  it("declares Soft Low's radius when no quality is given", () => {
    const omni = new THREE.PointLight();
    declarePositionalShadow(omni, SPOT);

    expect(readPositionalShadowDeclaration(omni)?.qualityRadius).toBe(2);
  });
});

describe('declareSunShadow', () => {
  it("scales the sun's filter by the quality's radius", () => {
    const sun = new THREE.DirectionalLight();
    declareSunShadow(sun, SUN, 'forward_plus', SHADOW_QUALITIES[5]);

    expect(readDirectionalShadowDeclaration(sun)?.filterRadius).toBe(4);
  });

  it("scales the sun's filter by Soft Low's radius when no quality is given", () => {
    const sun = new THREE.DirectionalLight();
    declareSunShadow(sun, SUN);

    expect(readDirectionalShadowDeclaration(sun)?.filterRadius).toBe(2);
  });
});
