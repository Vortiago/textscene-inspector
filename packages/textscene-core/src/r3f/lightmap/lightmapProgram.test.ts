import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bindLightmap, boundLightmap } from './lightmapProgram';
import { LightmapInstance, type LightmapAssignment } from './sceneLightmaps';

function assignment(): LightmapAssignment {
  const lightmap = new LightmapInstance(new THREE.Object3D());
  const user = {
    path: '../Floor',
    uvScale: { x: 0.25, y: 0.5, width: 0.5, height: 0.125 },
    sliceIndex: 2,
    subInstance: -1,
  };
  return { lightmap, user };
}

describe('bindLightmap', () => {
  it('gives a material the lightmap it was bound to', () => {
    const material = new THREE.MeshBasicMaterial();
    const bound = assignment();

    bindLightmap(material, bound);

    expect(boundLightmap(material)).toBe(bound);
  });

  it('gives a material bound to none no lightmap (edge case)', () => {
    expect(boundLightmap(new THREE.MeshBasicMaterial())).toBeUndefined();
  });

  it('takes the lightmap away on a rebind to none (edge case)', () => {
    const material = new THREE.MeshBasicMaterial();
    bindLightmap(material, assignment());

    bindLightmap(material, null);

    expect(boundLightmap(material)).toBeUndefined();
  });

  it('keeps the lightmap of each material apart (edge case)', () => {
    const first = new THREE.MeshBasicMaterial();
    const second = new THREE.MeshBasicMaterial();
    const bound = assignment();

    bindLightmap(first, bound);

    expect(boundLightmap(second)).toBeUndefined();
  });
});
