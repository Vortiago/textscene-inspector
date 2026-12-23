import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  instanceWorldBox,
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

describe('instanceWorldBox', () => {
  const box = new THREE.Box3(new THREE.Vector3(-1, -2, -3), new THREE.Vector3(1, 2, 3));

  /** A mesh whose instance has the bounds `worldBox` writes. */
  function meshOf(worldBox: RepeatInstance['worldBox']): THREE.Mesh {
    const mesh = new THREE.Mesh();
    mesh.onBeforeRender = () => {};
    setRepeatInstance(mesh.onBeforeRender, { ...INSTANCE, worldBox });
    return mesh;
  }

  it('writes the box of the instance a mesh draws a surface of', () => {
    const target = new THREE.Box3();
    expect(
      instanceWorldBox(
        meshOf((written) => void written.copy(box)),
        target
      )
    ).toBe(true);
    expect(target).toEqual(box);
  });

  it('answers false for an instance with no bounds', () => {
    expect(
      instanceWorldBox(
        meshOf((written) => void written.makeEmpty()),
        new THREE.Box3()
      )
    ).toBe(false);
  });

  it('answers false for a mesh that draws no instance', () => {
    expect(instanceWorldBox(new THREE.Mesh(), new THREE.Box3())).toBe(false);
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
