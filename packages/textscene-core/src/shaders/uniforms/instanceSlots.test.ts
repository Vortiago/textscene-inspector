import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  followInstanceUniforms,
  instanceUniformsOf,
  instanceUniformsLocationOf,
  instanceUniformsUserData,
  setInstanceUniforms,
} from './instanceSlots.js';

describe('instance slots in userData', () => {
  it("gives an object's draws the slots it holds", () => {
    const object = new THREE.Object3D();
    setInstanceUniforms(object, { location: 32 });

    expect(instanceUniformsOf(object)?.location).toBe(32);
    expect(instanceUniformsLocationOf(object)).toBe(32);
  });

  it('takes the slots away for null', () => {
    const object = new THREE.Object3D();
    setInstanceUniforms(object, { location: 32 });
    setInstanceUniforms(object, null);

    expect(instanceUniformsLocationOf(object)).toBe(-1);
  });

  it("follows its source's slots at each read", () => {
    const source = new THREE.Object3D();
    const object = new THREE.Object3D();
    followInstanceUniforms(object, source);
    setInstanceUniforms(source, { location: 64 });

    expect(instanceUniformsLocationOf(object)).toBe(64);
  });

  it('reads a userData value with no location as no slots (edge case)', () => {
    const object = new THREE.Object3D();
    object.userData = { ...instanceUniformsUserData(null), godotInstanceUniforms: 'text' };

    expect(instanceUniformsLocationOf(object)).toBe(-1);
  });
});
