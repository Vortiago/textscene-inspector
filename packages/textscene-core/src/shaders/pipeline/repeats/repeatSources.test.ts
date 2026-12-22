import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  repeatInstanceOf,
  repeatMaterialOf,
  setRepeatInstance,
  setRepeatMaterial,
  type RepeatInstance,
} from './repeatSources';

const INSTANCE: RepeatInstance = {
  isDrawn: () => true,
  lodIndex: () => 0,
  worldBox: (box: THREE.Box3) => void box.makeEmpty(),
};

describe('repeatInstanceOf', () => {
  it('reads the instance through the hook each mesh of its node draws with', () => {
    const hook = () => {};
    setRepeatInstance(hook, INSTANCE);
    const [first, second] = [new THREE.Mesh(), new THREE.Mesh()];
    first.onBeforeRender = second.onBeforeRender = hook;

    expect([repeatInstanceOf(first), repeatInstanceOf(second)]).toEqual([INSTANCE, INSTANCE]);
  });

  it('answers none for a mesh whose hook has no instance', () => {
    expect(repeatInstanceOf(new THREE.Mesh())).toBeUndefined();
  });
});

describe('repeatMaterialOf', () => {
  it('reads the repeat of a material whose draw holds several instances', () => {
    const material = new THREE.MeshBasicMaterial();
    const repeat = { capacity: 93, flagsOf: () => 0 };
    setRepeatMaterial(material, repeat);

    expect(repeatMaterialOf(material)).toBe(repeat);
  });

  it('answers none for a material that never repeats', () => {
    expect(repeatMaterialOf(new THREE.MeshBasicMaterial())).toBeUndefined();
  });

  it('answers none for a template whose draw holds one instance', () => {
    const material = new THREE.MeshBasicMaterial();
    setRepeatMaterial(material, { capacity: 1, flagsOf: () => 0 });

    expect(repeatMaterialOf(material)).toBeUndefined();
  });
});
