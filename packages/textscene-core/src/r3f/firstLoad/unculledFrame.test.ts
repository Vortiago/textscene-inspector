import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { uncullEveryObject } from './unculledFrame';

function sceneWith(...meshes: THREE.Mesh[]): THREE.Scene {
  const scene = new THREE.Scene();
  scene.add(...meshes);
  return scene;
}

describe('uncullEveryObject', () => {
  it('draws every object, in view or not', () => {
    const mesh = new THREE.Mesh();
    uncullEveryObject(sceneWith(mesh));

    expect(mesh.frustumCulled).toBe(false);
  });

  it("puts each object's culling back", () => {
    const mesh = new THREE.Mesh();
    uncullEveryObject(sceneWith(mesh))();

    expect(mesh.frustumCulled).toBe(true);
  });

  it('leaves an object that draws unculled as it is (edge case)', () => {
    const mesh = new THREE.Mesh();
    mesh.frustumCulled = false;
    uncullEveryObject(sceneWith(mesh))();

    expect(mesh.frustumCulled).toBe(false);
  });
});
