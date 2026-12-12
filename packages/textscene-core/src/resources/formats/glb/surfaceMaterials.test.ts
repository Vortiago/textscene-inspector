import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { forEachMaterialTexture } from './surfaceMaterials';

function visitedSlots(material: THREE.Material): [string, THREE.Texture][] {
  const visited: [string, THREE.Texture][] = [];
  forEachMaterialTexture(material, (texture, key) => visited.push([key, texture]));
  return visited;
}

describe('forEachMaterialTexture', () => {
  it('visits every slot that holds a texture, with its key', () => {
    const map = new THREE.Texture();
    const normalMap = new THREE.Texture();
    const material = new THREE.MeshStandardMaterial({ map, normalMap });

    expect(visitedSlots(material)).toEqual([
      ['map', map],
      ['normalMap', normalMap],
    ]);
  });

  it('visits nothing on a material without textures', () => {
    expect(visitedSlots(new THREE.MeshStandardMaterial())).toEqual([]);
  });

  it('visits a texture shared by two slots once per slot', () => {
    const shared = new THREE.Texture();
    const material = new THREE.MeshStandardMaterial({ roughnessMap: shared, metalnessMap: shared });

    expect(visitedSlots(material)).toEqual([
      ['roughnessMap', shared],
      ['metalnessMap', shared],
    ]);
  });
});
