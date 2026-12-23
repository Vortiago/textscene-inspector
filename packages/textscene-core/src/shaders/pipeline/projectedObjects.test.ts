import * as THREE from 'three';
import { WebGLProperties } from 'three/src/renderers/webgl/WebGLProperties.js';
import { WebGLRenderLists } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import { describe, expect, it } from 'vitest';
import { visibleSurfaces } from './opaqueSurfaces.js';
import { ProjectedObjects } from './projectedObjects.js';

const listsForContext = () => new WebGLRenderLists(new WebGLProperties());

function push(
  list: THREE.WebGLRenderList,
  mesh: THREE.Mesh<THREE.BoxGeometry, THREE.Material>,
  camera: THREE.Camera,
  order = 0
) {
  // WebGLRenderLists.js:122 takes a camera absent from the types.
  const pushItem = list.push as (...args: [...Parameters<typeof list.push>, THREE.Camera]) => void;
  pushItem(mesh, mesh.geometry, mesh.material, order, 1, null, camera);
}

describe('ProjectedObjects', () => {
  it('preserves the outer list through raw nested renders of the same scene', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const other = new THREE.PerspectiveCamera();
    const lists = listsForContext();
    const a = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const b = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    scene.add(a, b);
    const projected = new ProjectedObjects(scene);
    projected.begin(camera, lists);
    try {
      const outer = lists.get(scene, 0);
      const inside = lists.get(scene, 1);
      outer.init();
      push(outer, a, camera, 4);
      inside.init();
      push(inside, b, other, 9);
      inside.finish();
      expect(ProjectedObjects.forView(scene, camera)).toBeNull();
      outer.finish();
      for (const empty of [false, true]) {
        inside.init();
        expect(ProjectedObjects.isCollectingView).toBe(false);
        if (!empty) push(inside, b, other);
        inside.finish();
        expect(ProjectedObjects.forView(scene, other)).toBeNull();
        const view = ProjectedObjects.forView(scene, camera);
        expect(view?.objects).toEqual([a]);
        expect(view?.orders).toEqual([4]);
      }
    } finally {
      projected.end();
    }
  });

  it('leaves a different camera out when a before-render hook draws first', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const lists = listsForContext();
    const projected = new ProjectedObjects(scene);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    projected.begin(camera, lists);
    try {
      const list = lists.get(scene, 0);
      list.init();
      push(list, mesh, new THREE.PerspectiveCamera());
      list.finish();
      expect(ProjectedObjects.forView(scene, camera)).toBeNull();
      list.init();
      push(list, mesh, camera);
      list.finish();
      expect(ProjectedObjects.forView(scene, camera)?.objects).toEqual([mesh]);
    } finally {
      projected.end();
    }
  });

  it('reuses the current view before sorting, with the original camera and one entry per object', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const lists = listsForContext();
    const a = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const b = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const c = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    scene.add(a, b, c);
    const projected = new ProjectedObjects(scene);
    projected.begin(camera, lists);
    try {
      const list = lists.get(scene, 0);
      list.init();
      push(list, b, camera, 4);
      push(list, b, camera, 4);
      push(list, a, camera, 7);
      expect(ProjectedObjects.forView(scene, camera)).toBeNull();
      list.finish();
      expect(list.opaque).toHaveLength(3);
      expect(ProjectedObjects.forView(scene, new THREE.PerspectiveCamera())).toBeNull();
      expect(visibleSurfaces(scene, camera, () => true).map((s) => s.object)).toEqual([b, a]);
      expect(visibleSurfaces(scene, camera, () => true).map((s) => s.groupOrder)).toEqual([4, 7]);
      b.material.visible = false;
      expect(visibleSurfaces(scene, camera, () => true).map((s) => s.object)).toEqual([a]);
    } finally {
      projected.end();
    }
    expect(ProjectedObjects.forView(scene, camera)).toBeNull();
    expect(projected.objects).toHaveLength(0);
  });

  it('restores an outer view and handles a replaced context and a list aborted mid-projection', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const outer = new ProjectedObjects(scene);
    const inner = new ProjectedObjects(scene);
    const lists = listsForContext();
    outer.begin(camera, lists);
    try {
      const list = lists.get(scene, 0);
      list.init();
      list.finish();
      const id = ProjectedObjects.viewId;
      for (const context of [lists, listsForContext()]) {
        inner.begin(camera, context);
        try {
          context.get(scene, 1).init();
          expect(ProjectedObjects.isCollectingView).toBe(true);
          expect(ProjectedObjects.viewId).not.toBe(id);
        } finally {
          inner.end();
        }
        expect(ProjectedObjects.isCollectingView).toBe(false);
        expect(ProjectedObjects.viewId).toBe(id);
        expect(ProjectedObjects.forView(scene, camera)).toBe(outer);
      }
    } finally {
      outer.end();
    }
  });

  it('publishes an empty list after the last mesh leaves the scene', () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const scene = new THREE.Scene().add(mesh);
    const camera = new THREE.PerspectiveCamera();
    const lists = listsForContext();
    const projected = new ProjectedObjects(scene);
    for (const visible of [true, false]) {
      if (!visible) scene.remove(mesh);
      projected.begin(camera, lists);
      try {
        const list = lists.get(scene, 0);
        list.init();
        if (visible) push(list, mesh, camera, 4);
        list.finish();
        const view = ProjectedObjects.forView(scene, camera);
        expect(view?.objects).toEqual(visible ? [mesh] : []);
        expect(view?.orders).toEqual(visible ? [4] : []);
      } finally {
        projected.end();
      }
    }
  });
});
