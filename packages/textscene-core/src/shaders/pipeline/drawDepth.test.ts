import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { perObject } from '@textscene/utils/perObject';
import { skinnedCubeAt } from '../spatial/skinnedCube.testkit';
import { drawSortDepth, measurePosedInstances, writeInstancePose, POSE_SCOPE } from './drawDepth';
import { setDrawPlace, setStandIn } from './drawPlace';
import { setRepeatInstance, type RepeatInstance } from './repeats/repeatSources';
import { RepeatView } from './repeats/surfaceRepeat';

const CAMERA = new THREE.PerspectiveCamera(70, 1, 0.05, 4000);
CAMERA.updateMatrixWorld();

const ONE = new THREE.Vector3(1, 1, 1);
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
  worldBox: (box) => void box.setFromCenterAndSize(new THREE.Vector3(0, 0, z), ONE),
  ...fields,
});

/** A skinned unit cube on one bone at `z`, drawn with the hooks of `instance`. */
function skinnedAt(z: number, instance: RepeatInstance): THREE.SkinnedMesh {
  const mesh = skinnedCubeAt(z);
  mesh.onBeforeRender = hooksOf(instance);
  return mesh;
}

/** The skinned primitives of one glTF mesh, one at each of `depths`, whose instance box is at 3. */
function skinnedPrimitivesAt(...depths: number[]): THREE.SkinnedMesh[] {
  const primitives: THREE.SkinnedMesh[] = [];
  const instance = instanceBoxAt(-3, { drawnSurfaces: () => primitives });
  primitives.push(...depths.map((depth) => skinnedAt(-depth, instance)));
  return primitives;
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

  it('measures a skinned instance over its skinned surfaces that the lists leave out', () => {
    const [near] = skinnedPrimitivesAt(8, 12) as [THREE.SkinnedMesh];
    measurePosedInstances({ opaque: [], transparent: [{ object: near }], transmissive: [] });

    expect(drawSortDepth(near, near.geometry, VIEW)).toBeCloseTo(10);
  });

  it('measures a skinned instance from its one listed surface, which three does not skin', () => {
    const surfaces: THREE.Object3D[] = [];
    const instance = instanceBoxAt(-3, { drawnSurfaces: () => surfaces });
    const lines = boxAt(-12);
    lines.onBeforeRender = hooksOf(instance);
    surfaces.push(skinnedAt(-8, instance), lines);
    measurePosedInstances({ opaque: [], transparent: [{ object: lines }], transmissive: [] });

    expect(drawSortDepth(lines, lines.geometry, VIEW)).toBeCloseTo(10);
  });

  it('measures a skinned surface that three culls at the pose of its bones now', () => {
    const [listed, culled] = skinnedPrimitivesAt(8, 8) as [THREE.SkinnedMesh, THREE.SkinnedMesh];
    culled.skeleton.bones[0]!.matrixWorld.setPosition(0, 0, -12);
    measurePosedInstances({ opaque: [], transparent: [{ object: listed }], transmissive: [] });

    expect(drawSortDepth(listed, listed.geometry, VIEW)).toBeCloseTo(10);
  });

  it('measures a skinned body from the draw below it that the list holds alone', () => {
    const body = skinnedAt(-8, instanceBoxAt(-3));
    const lines = boxAt(-12);
    lines.onBeforeRender = body.onBeforeRender;
    body.add(lines);
    measurePosedInstances({ opaque: [], transparent: [{ object: lines }], transmissive: [] });

    expect(drawSortDepth(lines, lines.geometry, VIEW)).toBeCloseTo(10);
  });

  it("measures an instance that nothing skins to the instance's box", () => {
    const surfaces: THREE.Object3D[] = [];
    const instance = instanceBoxAt(-3, { drawnSurfaces: () => surfaces });
    const mesh = boxAt(-8);
    mesh.onBeforeRender = hooksOf(instance);
    surfaces.push(mesh);
    measurePosedInstances({ opaque: [], transparent: [{ object: mesh }], transmissive: [] });

    expect(drawSortDepth(mesh, mesh.geometry, VIEW)).toBeCloseTo(3);
  });

  it('reads no draw beside a skinned instance, so many siblings cost no pass over each other', () => {
    const mesh = skinnedAt(-10, instanceBoxAt(-3));
    const sibling = new THREE.Object3D();
    const readHook = vi.fn(() => () => {});
    Object.defineProperty(sibling, 'onBeforeRender', { get: readHook });
    new THREE.Group().add(mesh, sibling);
    measurePosedInstances({ opaque: [], transparent: [{ object: mesh }], transmissive: [] });

    expect(readHook).not.toHaveBeenCalled();
  });

  it('measures a skinned instance over the surfaces three does not skin, at their rest box', () => {
    const instance = instanceBoxAt(-3);
    const body = skinnedAt(-8, instance);
    const lines = new THREE.Mesh(new THREE.BoxGeometry());
    lines.onBeforeRender = body.onBeforeRender;
    lines.position.z = -12;
    new THREE.Group().add(body);
    body.add(lines);
    lines.updateMatrixWorld();
    measurePosedInstances({ opaque: [], transparent: [{ object: body }], transmissive: [] });

    expect(drawSortDepth(body, body.geometry, VIEW)).toBeCloseTo(10);
  });

  it('measures the points of a skinned surface, listed alone, by the pose of their surface', () => {
    const instance = instanceBoxAt(-3);
    const body = skinnedAt(-8, instance);
    const points = new THREE.Points(new THREE.BoxGeometry());
    points.onBeforeRender = body.onBeforeRender;
    points.position.z = -12;
    setStandIn(points, body, 0);
    new THREE.Group().add(body);
    body.add(points);
    points.updateMatrixWorld();
    measurePosedInstances({ opaque: [], transparent: [{ object: points }], transmissive: [] });

    expect(drawSortDepth(points, points.geometry, VIEW)).toBeCloseTo(8);
  });

  it('measures a skinned instance over all its surfaces from the link of one of them', () => {
    const [near] = skinnedPrimitivesAt(8, 12) as [THREE.SkinnedMesh];
    const link = skinnedCubeAt(-8);
    link.onBeforeRender = near.onBeforeRender;
    near.add(link);
    measurePosedInstances({ opaque: [{ object: link }], transparent: [], transmissive: [] });

    expect(drawSortDepth(near, near.geometry, VIEW)).toBeCloseTo(10);
  });

  it('measures the pose of a skinned surface once a render, however many passes draw over it', () => {
    const body = skinnedAt(-8, instanceBoxAt(-3));
    const pass = skinnedCubeAt(-8);
    pass.onBeforeRender = body.onBeforeRender;
    setDrawPlace(pass, { pass: 1 });
    const { skeleton } = body;
    const readSkeleton = vi.fn(() => skeleton);
    for (const draw of [body, pass]) Object.defineProperty(draw, 'skeleton', { get: readSkeleton });
    body.add(pass);
    measurePosedInstances({ opaque: [{ object: body }], transparent: [{ object: pass }], transmissive: [] });

    expect(readSkeleton).toHaveBeenCalledOnce();
  });

  it('measures each skinned draw of hooks that many instances share to its own pose', () => {
    const shared = instanceBoxAt(-3, { isShared: true, worldBox: (box) => void box.makeEmpty() });
    const [near, far] = [skinnedAt(-8, shared), skinnedAt(-12, shared)];
    new THREE.Group().add(near, far);
    measurePosedInstances({ opaque: [], transparent: [{ object: near }, { object: far }], transmissive: [] });

    expect(drawSortDepth(far, far.geometry, VIEW)).toBeCloseTo(12);
  });

  it('measures the pose of this render alone', () => {
    const mesh = skinnedAt(-10, instanceBoxAt(-3));
    measurePosedInstances({ opaque: [], transparent: [{ object: mesh }], transmissive: [] });
    mesh.skeleton.bones[0]!.position.z = -20;
    mesh.skeleton.bones[0]!.updateMatrixWorld();
    mesh.skeleton.update();
    measurePosedInstances({ opaque: [], transparent: [{ object: mesh }], transmissive: [] });

    expect(drawSortDepth(mesh, mesh.geometry, VIEW)).toBeCloseTo(20);
  });

  it('keeps the pose its render measured through a render nested inside a draw', () => {
    const [near] = skinnedPrimitivesAt(8, 12) as [THREE.SkinnedMesh];
    measurePosedInstances({ opaque: [], transparent: [{ object: near }], transmissive: [] });
    POSE_SCOPE.leaveDraw();
    measurePosedInstances({ opaque: [], transparent: [], transmissive: [] });
    POSE_SCOPE.returnToDraw();

    expect(drawSortDepth(near, near.geometry, VIEW)).toBeCloseTo(10);
  });

  it('measures a skinned instance to its rest box once a later render lists none of its draws', () => {
    const mesh = skinnedAt(-10, instanceBoxAt(-3));
    measurePosedInstances({ opaque: [], transparent: [{ object: mesh }], transmissive: [] });
    measurePosedInstances({ opaque: [], transparent: [], transmissive: [] });

    expect(drawSortDepth(mesh, mesh.geometry, VIEW)).toBeCloseTo(3);
  });

  it("bounds the pose by the instance's own rule, as a custom_aabb replaces it", () => {
    const boundPose = (box: THREE.Box3) => void box.setFromCenterAndSize(new THREE.Vector3(0, 0, -4), ONE);
    const mesh = skinnedAt(-10, instanceBoxAt(-3, { boundPose }));
    measurePosedInstances({ opaque: [], transparent: [{ object: mesh }], transmissive: [] });

    expect(drawSortDepth(mesh, mesh.geometry, VIEW)).toBeCloseTo(4);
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

describe('writeInstancePose', () => {
  const centreZ = (box: THREE.Box3) => box.getCenter(new THREE.Vector3()).z;

  it('writes the pose this render measured over every skinned surface of the instance', () => {
    const [near] = skinnedPrimitivesAt(8, 12) as [THREE.SkinnedMesh];
    measurePosedInstances({ opaque: [], transparent: [{ object: near }], transmissive: [] });
    const box = new THREE.Box3();
    writeInstancePose(near, box);

    expect(centreZ(box)).toBeCloseTo(-10);
  });

  it('writes nothing for a draw that is not skinned', () => {
    expect(writeInstancePose(new THREE.Mesh(), new THREE.Box3())).toBe(false);
  });

  it("writes the draw's own pose where this render did not measure its instance", () => {
    const [near] = skinnedPrimitivesAt(8, 12) as [THREE.SkinnedMesh];
    measurePosedInstances({ opaque: [], transparent: [], transmissive: [] });
    const box = new THREE.Box3();
    writeInstancePose(near, box);

    expect(centreZ(box)).toBeCloseTo(-8);
  });
});
