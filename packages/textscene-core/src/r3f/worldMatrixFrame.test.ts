import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { refreshWorld, rootOf, withWorldFrame } from './worldMatrixFrame';

const xOf = (object: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(object.matrixWorld).x;

/** A child under a parent moved to x 3, in a scene of its own, with stale world matrices. */
function movedChild() {
  const root = new THREE.Scene();
  const parent = new THREE.Object3D();
  const child = new THREE.Object3D();
  root.add(parent);
  parent.add(child);
  parent.position.x = 3;
  return { root, child };
}

describe('refreshWorld', () => {
  it('refreshes the ancestors of an object outside a world frame', () => {
    const { child } = movedChild();
    refreshWorld(child);
    expect(xOf(child)).toBe(3);
  });

  it("leaves the frame's scene to its one pass", () => {
    const { root, child } = movedChild();
    const walks = vi.spyOn(root, 'updateMatrixWorld');
    withWorldFrame(root, () => refreshWorld(child));
    expect([walks.mock.calls.length, xOf(child)]).toEqual([1, 3]);
  });

  it('refreshes a detached scene once in a frame, however many of its objects ask', () => {
    const frameScene = new THREE.Scene();
    const { root, child } = movedChild();
    const walks = vi.spyOn(root, 'updateMatrixWorld');
    withWorldFrame(frameScene, () => {
      refreshWorld(child);
      refreshWorld(child);
    });
    expect([walks.mock.calls.length, xOf(child)]).toEqual([1, 3]);
  });

  it('keeps a root refreshed in a nested frame refreshed for the outer frame', () => {
    const { root, child } = movedChild();
    const walks = vi.spyOn(root, 'updateMatrixWorld');
    withWorldFrame(new THREE.Scene(), () => {
      refreshWorld(child);
      withWorldFrame(new THREE.Scene(), () => refreshWorld(child));
      refreshWorld(child);
    });
    expect(walks.mock.calls.length).toBe(2);
  });
});

describe('rootOf', () => {
  it('climbs to the top ancestor', () => {
    const { root, child } = movedChild();
    expect(rootOf(child)).toBe(root);
  });

  it('gives an object without a parent itself', () => {
    const alone = new THREE.Object3D();
    expect(rootOf(alone)).toBe(alone);
  });

  it('follows an object to its new parent', () => {
    const { child } = movedChild();
    const other = new THREE.Scene().add(child);
    expect(rootOf(child)).toBe(other);
  });
});
