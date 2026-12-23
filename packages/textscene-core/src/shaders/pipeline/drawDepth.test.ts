import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { perObject } from '@textscene/utils/perObject';
import { skinnedCubeAt } from '../spatial/skinnedCube.testkit';
import { drawSortDepth, measurePosedInstances } from './drawDepth';
import { setRepeatInstance, type RepeatInstance } from './repeats/repeatSources';
import { RepeatView } from './repeats/surfaceRepeat';

const CAMERA = new THREE.PerspectiveCamera(70, 1, 0.05, 4000);
CAMERA.updateMatrixWorld();

const VIEW = new RepeatView();
VIEW.lookThrough(CAMERA);

/** A unit box at `z` on the view axis, drawn with the hooks of `instance`, or of none. */
function boxAt(z: number, instance?: RepeatInstance): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry());
  mesh.position.set(0, 0, z);
  mesh.updateMatrixWorld();
  if (instance) {
    mesh.onBeforeRender = () => {};
    setRepeatInstance(mesh.onBeforeRender, instance);
  }
  return mesh;
}

/** An instance whose box is the unit box round `z` on the view axis. */
const instanceBoxAt = (z: number, fields: Partial<RepeatInstance> = {}): RepeatInstance => ({
  isDrawn: () => true,
  lodIndex: () => 0,
  worldBox: (box) => void box.setFromCenterAndSize(new THREE.Vector3(0, 0, z), new THREE.Vector3(1, 1, 1)),
  ...fields,
});

/** A skinned unit cube on one bone at `z`, drawn with the hooks of `instance`. */
function skinnedAt(z: number, instance: RepeatInstance): THREE.SkinnedMesh {
  const mesh = skinnedCubeAt(z);
  mesh.onBeforeRender = hooksOf(instance);
  return mesh;
}

/** One hook for each instance, as an instance's draws share its hooks. */
const hooksOf = perObject((instance: RepeatInstance): THREE.Object3D['onBeforeRender'] => {
  const hook = () => {};
  setRepeatInstance(hook, instance);
  return hook;
});

describe('drawSortDepth', () => {
  it('measures a draw of no instance to the centre of its own box', () => {
    const mesh = boxAt(-6);
    mesh.geometry.translate(0, 0, -2);

    expect(drawSortDepth(mesh, mesh.geometry, VIEW)).toBeCloseTo(8);
  });

  it('measures a draw of an empty geometry to its own origin, as an empty box is a point', () => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry());
    mesh.position.set(0, 0, -7);
    mesh.updateMatrixWorld();

    expect(drawSortDepth(mesh, mesh.geometry, VIEW)).toBeCloseTo(7);
  });

  it("measures a draw of an instance to the instance's box", () => {
    const mesh = boxAt(-6, instanceBoxAt(-10));

    expect(drawSortDepth(mesh, mesh.geometry, VIEW)).toBeCloseTo(10);
  });

  it('measures a skinned instance to the box of its pose, which its rest box does not follow', () => {
    const mesh = skinnedAt(-10, instanceBoxAt(-3));
    measurePosedInstances({ opaque: [], transparent: [{ object: mesh }], transmissive: [] });

    expect(drawSortDepth(mesh, mesh.geometry, VIEW)).toBeCloseTo(10);
  });

  it('measures every surface of a skinned instance to the box of all its posed surfaces', () => {
    const instance = instanceBoxAt(-3);
    const near = skinnedAt(-8, instance);
    const far = skinnedAt(-12, instance);
    measurePosedInstances({ opaque: [{ object: far }], transparent: [{ object: near }], transmissive: [] });

    expect(drawSortDepth(near, near.geometry, VIEW)).toBeCloseTo(10);
  });

  it('measures a skinned instance to its rest box once a later render lists none of its draws', () => {
    const mesh = skinnedAt(-10, instanceBoxAt(-3));
    measurePosedInstances({ opaque: [], transparent: [{ object: mesh }], transmissive: [] });
    measurePosedInstances({ opaque: [], transparent: [], transmissive: [] });

    expect(drawSortDepth(mesh, mesh.geometry, VIEW)).toBeCloseTo(3);
  });

  it("subtracts the instance's sorting_offset", () => {
    const sorting = () => ({ offset: 4, usesAabbCenter: true });
    const mesh = boxAt(-6, instanceBoxAt(-10, { sorting }));

    expect(drawSortDepth(mesh, mesh.geometry, VIEW)).toBeCloseTo(6);
  });

  it("measures to the node's origin where sorting_use_aabb_center is off", () => {
    const sorting = () => ({ offset: 0, usesAabbCenter: false });
    const nodeMatrixWorld = (target: THREE.Matrix4) => (target.makeTranslation(0, 0, -3), true);
    const mesh = boxAt(-6, instanceBoxAt(-10, { sorting, nodeMatrixWorld }));

    expect(drawSortDepth(mesh, mesh.geometry, VIEW)).toBeCloseTo(3);
  });

  it("measures to the drawn object's origin where the node's pose is the object's", () => {
    const sorting = () => ({ offset: 0, usesAabbCenter: false });
    const mesh = boxAt(-6, instanceBoxAt(-10, { sorting, nodeMatrixWorld: () => false }));

    expect(drawSortDepth(mesh, mesh.geometry, VIEW)).toBeCloseTo(6);
  });
});
