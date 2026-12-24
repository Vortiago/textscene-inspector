import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { writePosedBox } from './posedBox.js';

/** Two corners of a unit cube on bone 0 and (2, 0, 0) on bone 1, each bone at its place in `bones`. */
function skinned(bones: readonly THREE.Vector3Tuple[], weights = [1, 1, 1]): THREE.SkinnedMesh {
  const geometry = new THREE.BufferGeometry();
  const attribute = (values: readonly number[], itemSize: number) =>
    new THREE.BufferAttribute(new Float32Array(values), itemSize);
  geometry.setAttribute('position', attribute([0, 0, 0, 1, 1, 1, 2, 0, 0], 3));
  geometry.setAttribute('skinIndex', attribute([0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0], 4));
  geometry.setAttribute(
    'skinWeight',
    attribute(
      weights.flatMap((weight) => [weight, 0, 0, 0]),
      4
    )
  );
  const mesh = new THREE.SkinnedMesh(geometry);
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bind(
    new THREE.Skeleton(
      bones.map((at) => {
        const bone = new THREE.Bone();
        bone.position.set(...at);
        bone.updateMatrixWorld(true);
        return bone;
      }),
      bones.map(() => new THREE.Matrix4())
    ),
    new THREE.Matrix4()
  );
  mesh.skeleton.update();
  return mesh;
}

/** The boxes one measure copies where the last of `boneCount` bones moves every vertex. */
function boxesCopied(boneCount: number): number {
  const mesh = skinned(Array.from({ length: boneCount }, (): THREE.Vector3Tuple => [0, 0, 0]));
  const joints = mesh.geometry.getAttribute('skinIndex');
  for (let vertex = 0; vertex < joints.count; vertex++) joints.setX(vertex, boneCount - 1);
  const copy = vi.spyOn(THREE.Box3.prototype, 'copy');
  writePosedBox(mesh, new THREE.Box3());
  const copies = copy.mock.calls.length;
  copy.mockRestore();
  return copies;
}

/** The box of `mesh` under its pose, as its two corners. */
function posed(mesh: THREE.SkinnedMesh): number[][] {
  const box = new THREE.Box3();
  expect(writePosedBox(mesh, box)).toBe(true);
  return [box.min.toArray(), box.max.toArray()];
}

describe('writePosedBox', () => {
  it('moves the vertices of each bone with the bone', () => {
    expect(
      posed(
        skinned([
          [0, 5, 0],
          [0, 0, -3],
        ])
      )
    ).toEqual(
      [
        [0, 0, -3],
        [2, 6, 1],
      ].map((corner) => corner.map((side) => expect.closeTo(side, 4)))
    );
  });

  it('places the box in the world', () => {
    const mesh = skinned([
      [0, 0, 0],
      [0, 0, 0],
    ]);
    mesh.position.set(10, 0, 0);
    mesh.updateMatrixWorld(true);
    expect(posed(mesh)[0]).toEqual([10, 0, 0]);
  });

  it('turns the box round all bones, not the box of each bone', () => {
    const mesh = skinned([
      [0, 0, 0],
      [0, 0, -4],
    ]);
    mesh.rotation.y = Math.PI / 4;
    mesh.updateMatrixWorld(true);
    // The box round both bones ends at x = 2 and z = 1, where no vertex lies.
    expect(posed(mesh)[1]![0]).toBeCloseTo((2 + 1) * Math.SQRT1_2, 4);
  });

  it('follows a bone that moves', () => {
    const mesh = skinned([
      [0, 0, 0],
      [0, 0, 0],
    ]);
    const before = posed(mesh);
    mesh.skeleton.bones[1]!.matrixWorld.makeTranslation(4, 0, 0);
    mesh.skeleton.update();
    expect(before[1]![0]).toBeCloseTo(2, 4);
    expect(posed(mesh)[1]![0]).toBeCloseTo(6, 4);
  });

  it('follows a bone of a surface three culls, whose bone matrices three leaves at an older pose', () => {
    const mesh = skinned([
      [0, 0, 0],
      [0, 0, 0],
    ]);
    mesh.skeleton.bones[1]!.matrixWorld.makeTranslation(4, 0, 0);
    expect(posed(mesh)[1]![0]).toBeCloseTo(6, 4);
  });

  it('leaves out a bone that no vertex takes a weight from', () => {
    expect(
      posed(
        skinned([
          [0, 0, 0],
          [0, 0, 0],
          [50, 0, 0],
        ])
      )[1]![0]
    ).toBeCloseTo(2, 4);
  });

  it.each([
    ['no joint, in a file with fewer joints than vertices', undefined],
    ['a joint below 0', -1],
    ['a joint between two bones', 0.5],
  ])('leaves out a vertex that names %s', (_, joint) => {
    const mesh = skinned([
      [0, 0, 0],
      [0, 0, 0],
    ]);
    const last = joint === undefined ? [] : [joint, 0, 0, 0];
    const joints = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, ...last]);
    mesh.geometry.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
    // The other two vertices end at x = 1, and this one lies at x = 2.
    expect(posed(mesh)[1]![0]).toBeCloseTo(1, 4);
  });

  it('has no box where no vertex has a weight (edge case)', () => {
    expect(
      writePosedBox(
        skinned(
          [
            [0, 0, 0],
            [0, 0, 0],
          ],
          [0, 0, 0]
        ),
        new THREE.Box3()
      )
    ).toBe(false);
  });

  it('leaves out a bone the skeleton does not hold (edge case)', () => {
    expect(posed(skinned([[0, 0, 0]]))[1]![0]).toBeCloseTo(1, 4);
  });

  it('visits only the bones that move a vertex', () => {
    expect(boxesCopied(1000)).toBe(boxesCopied(1));
  });
});
