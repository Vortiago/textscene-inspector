import * as THREE from 'three';
import { WebGLProperties } from 'three/src/renderers/webgl/WebGLProperties.js';
import { WebGLRenderLists } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import { describe, expect, it } from 'vitest';
import { WorldTransforms } from '../../r3f/sceneCull/worldTransforms';
import { ProjectedObjects } from '../pipeline/projectedObjects';
import { SceneCasters } from './sceneCasters';

function caster(): THREE.Mesh {
  const mesh = new THREE.Mesh();
  mesh.castShadow = true;
  return mesh;
}

describe('SceneCasters', () => {
  it('keeps a caster outside the colour frustum and drops hidden subtrees and non-casters', () => {
    const outside = caster();
    outside.position.z = 500;
    const hidden = new THREE.Group().add(caster());
    hidden.visible = false;
    const light = new THREE.PointLight();
    light.castShadow = true;
    const scene = new THREE.Scene().add(outside, hidden, new THREE.Mesh(), light);
    expect(new SceneCasters().collect(scene)).toEqual([outside]);
  });

  it('reads a changed cast mode and releases removed objects', () => {
    const first = caster();
    const next = new THREE.Mesh();
    const scene = new THREE.Scene().add(first, next);
    const list = new SceneCasters();
    expect(list.collect(scene)).toEqual([first]);
    first.castShadow = false;
    next.castShadow = true;
    expect(list.collect(scene)).toEqual([next]);
    scene.remove(next);
    expect(list.collect(scene)).toEqual([]);
  });

  it('uses the whole indexed tree before camera projection and sees edits before the index rebuilds', () => {
    const child = caster();
    const parent = new THREE.Group().add(child);
    class CountedScene extends THREE.Scene {
      walks = 0;
      override traverseVisible(visit: (object: THREE.Object3D) => void): void {
        this.walks++;
        super.traverseVisible(visit);
      }
    }
    const scene = new CountedScene().add(parent);
    const transforms = new WorldTransforms(scene);
    transforms.update();
    const frame = new ProjectedObjects(scene);
    frame.begin(new THREE.PerspectiveCamera(), new WebGLRenderLists(new WebGLProperties()), transforms);
    try {
      const list = new SceneCasters();
      expect(frame.objects).toHaveLength(0);
      const walks = scene.walks;
      expect(list.collect(scene)).toEqual([child]);
      parent.visible = false;
      expect(list.collect(scene)).toHaveLength(0);
      expect(scene.walks).toBe(walks);
      const added = caster();
      scene.add(added);
      expect(transforms.drawables).toBeNull();
      expect(list.collect(scene)).toEqual([added]);
      expect(scene.walks).toBe(walks + 1);
      transforms.update();
      const rebuilt = scene.walks;
      expect(list.collect(scene)).toEqual([added]);
      expect(scene.walks).toBe(rebuilt);
    } finally {
      frame.end();
    }
  });
});
