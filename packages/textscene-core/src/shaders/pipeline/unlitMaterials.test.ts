import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { readsLight, setUnlit } from './unlitMaterials.js';

describe('readsLight', () => {
  it('holds for a lit material of three', () => {
    expect(readsLight(new THREE.MeshStandardMaterial())).toBe(true);
  });

  it('holds for a material it knows nothing of, as one may read the shadow maps (edge case)', () => {
    expect(readsLight(new THREE.ShaderMaterial())).toBe(true);
  });

  it.each([
    ['MeshBasicMaterial', new THREE.MeshBasicMaterial()],
    ['MeshDepthMaterial', new THREE.MeshDepthMaterial()],
    ['MeshDistanceMaterial', new THREE.MeshDistanceMaterial()],
    ['MeshNormalMaterial', new THREE.MeshNormalMaterial()],
    ['MeshMatcapMaterial', new THREE.MeshMatcapMaterial()],
    ['LineBasicMaterial', new THREE.LineBasicMaterial()],
    ['PointsMaterial', new THREE.PointsMaterial()],
    ['SpriteMaterial', new THREE.SpriteMaterial()],
  ])('fails for three’s %s, whose program reads no light', (_name, material) => {
    expect(readsLight(material)).toBe(false);
  });

  it('fails for a material marked unlit', () => {
    const material = new THREE.ShaderMaterial();
    setUnlit(material);
    expect(readsLight(material)).toBe(false);
  });
});
