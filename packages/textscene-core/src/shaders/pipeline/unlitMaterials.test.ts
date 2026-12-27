import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { atlasRead, readsLight, setAtlasRead } from './unlitMaterials.js';

describe('raw depth from an atlas', () => {
  it('assumes a soft shadow read for an unmarked shader material', () => {
    expect(atlasRead(new THREE.ShaderMaterial())).toBe('soft');
  });

  it.each(['soft', 'compare', 'unlit', 'transmittance', 'raw'] as const)(
    'records %s for one material',
    (read) => {
      const material = new THREE.ShaderMaterial();
      setAtlasRead(material, read === 'soft' ? 'transmittance' : 'soft');
      expect(atlasRead(material)).not.toBe(read);
      setAtlasRead(material, read);
      expect(atlasRead(material)).toBe(read);
    }
  );
});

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
    setAtlasRead(material, 'unlit');
    expect(readsLight(material)).toBe(false);
  });
});
