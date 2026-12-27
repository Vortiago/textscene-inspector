import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { lightSizeUserData, readLightSizeDeclaration } from './lightSize.js';

describe('light size', () => {
  it('preserves an area light’s size across a clone', () => {
    const light = new THREE.RectAreaLight();
    light.userData = lightSizeUserData(0.5);
    expect(readLightSizeDeclaration(light.clone())?.size).toBe(0.5);
  });

  it('distinguishes an explicit zero from a light with no declaration', () => {
    const light = new THREE.PointLight();
    expect(readLightSizeDeclaration(light)).toBeNull();
    light.userData = lightSizeUserData(0);
    expect(readLightSizeDeclaration(light)?.size).toBe(0);
  });

  it('rejects a malformed declaration after a scene edit', () => {
    const light = new THREE.SpotLight();
    light.userData = lightSizeUserData(2);
    Object.assign(light.userData, { godotLightSize: { size: 'two' } });
    expect(readLightSizeDeclaration(light)).toBeNull();
  });
});
