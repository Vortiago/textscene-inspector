import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyStoredSampler, PLAIN_SAMPLER } from './storedSampler.js';

describe('the stored sampler of a back buffer', () => {
  it('uses the requested anisotropy for a repeating texture without changing its filters', () => {
    const texture = new THREE.Texture();
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestMipmapLinearFilter;
    applyStoredSampler(texture, { anisotropy: 8, repeats: true, clamps: false });
    expect(texture).toMatchObject({
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      anisotropy: 8,
      magFilter: THREE.NearestFilter,
      minFilter: THREE.NearestMipmapLinearFilter,
    });
  });

  it('keeps the primary texture repeating when another read needs a clamped twin', () => {
    const texture = new THREE.Texture();
    applyStoredSampler(texture, { anisotropy: 4, repeats: true, clamps: true });
    expect(texture.wrapS).toBe(THREE.RepeatWrapping);
    expect(texture.wrapT).toBe(THREE.RepeatWrapping);
  });

  it('leaves no stale wrap or anisotropy when the last anisotropic read goes away', () => {
    const texture = new THREE.Texture();
    applyStoredSampler(texture, { anisotropy: 2, repeats: true, clamps: false });
    applyStoredSampler(texture, PLAIN_SAMPLER);
    expect(texture.wrapS).toBe(THREE.ClampToEdgeWrapping);
    expect(texture.wrapT).toBe(THREE.ClampToEdgeWrapping);
    expect(texture.anisotropy).toBe(1);
  });
});
