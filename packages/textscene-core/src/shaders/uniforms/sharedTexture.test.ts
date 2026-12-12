import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { sharedSlot, sharedTexture } from './sharedTexture.js';

class SharedDataTexture extends sharedTexture(THREE.DataTexture) {}

describe('sharedTexture', () => {
  it('gives a texture whose clone is itself', () => {
    const texture = new SharedDataTexture(null, 1, 1);

    expect(texture.clone()).toBe(texture);
  });

  it("keeps the base class's constructor arguments (edge case)", () => {
    const texture = new SharedDataTexture(null, 4, 2);

    expect([texture.image.width, texture.image.height]).toEqual([4, 2]);
  });

  it('survives the clone three makes of each uniform (edge case)', () => {
    const texture = new SharedDataTexture(null, 1, 1);

    const uniforms = THREE.UniformsUtils.clone({ map: { value: texture } });

    expect(uniforms.map.value).toBe(texture);
  });
});

describe('sharedSlot', () => {
  it('makes a texture of the base class whose clone is itself', () => {
    const slot = sharedSlot(THREE.DataArrayTexture);

    expect([slot instanceof THREE.DataArrayTexture, slot.clone() === slot]).toEqual([true, true]);
  });

  it('makes a new texture at each call', () => {
    expect(sharedSlot(THREE.DataTexture)).not.toBe(sharedSlot(THREE.DataTexture));
  });
});
