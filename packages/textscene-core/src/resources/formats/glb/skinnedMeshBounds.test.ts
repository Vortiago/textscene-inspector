import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { moveSkinnedBounds } from './skinnedMeshBounds';

const AT_REST = new THREE.Matrix4();
/** The ends of the four diagonals of a box, whose centre is off the origin. */
const VERTICES = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].flatMap((z) => [x, y + 2, z])));
const COUNT = VERTICES.length / 3;

/** A skinned box on one bone, with the sphere that three gives it where the bone stands first. */
function skinnedBox(first = AT_REST) {
  const bone = new THREE.Bone();
  bone.matrixWorld.copy(first);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(VERTICES, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(COUNT * 4), 4));
  const weights = Array.from({ length: COUNT }, () => [1, 0, 0, 0]).flat();
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const mesh = new THREE.SkinnedMesh(geometry);
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bind(new THREE.Skeleton([bone], [new THREE.Matrix4()]), new THREE.Matrix4());
  mesh.computeBoundingSphere();
  let from = first;
  return {
    mesh,
    /** The radius that three computed first. */
    radius: mesh.boundingSphere!.radius,
    moveTo(to: THREE.Matrix4) {
      bone.matrixWorld.copy(to);
      moveSkinnedBounds(mesh, from, to);
      from = to;
    },
  };
}

/** Expects the sphere to hold each vertex of the mesh where the bone stands now. */
function expectHeld(mesh: THREE.SkinnedMesh) {
  const { center, radius } = mesh.boundingSphere!;
  for (let i = 0; i < COUNT; i++)
    expect(mesh.getVertexPosition(i, new THREE.Vector3()).distanceTo(center)).toBeLessThan(radius + 1e-6);
}

const turned = (x: number, y: number, z: number) =>
  new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, y, z));
const scaled = (x: number, y: number, z: number) => new THREE.Matrix4().makeScale(x, y, z);
const moved = (x: number) => new THREE.Matrix4().makeTranslation(x, 0, 0);
/** Each axis keeps its length 1, and the line between two of them grows by the root of 1.6. */
const SHEARS = {
  xy: new THREE.Matrix4().set(1, 0.6, 0, 0, 0, 0.8, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1),
  yz: new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, -0.6, 0, 0, 0, 0.8, 0, 0, 0, 0, 1),
  zx: new THREE.Matrix4().set(0.8, 0, 0, 0, 0, 1, 0, 0, -0.6, 0, 1, 0, 0, 0, 0, 1),
};
/** Its determinant is a rounding remainder, not 0, and its inverse gives a step of a likely size. */
const FLAT_BY_ROUNDING = turned(0.1, 0.7, 0.2)
  .multiply(scaled(1, 0, 1))
  .multiply(turned(0.9, 0.7, 0.2));

describe('moveSkinnedBounds', () => {
  it.each([
    ['a move', moved(-20), 1],
    ['a turn', turned(1, 2, 3), 1],
    ['a mirror', scaled(1, -1, 1), 1],
    ['an even scale', scaled(1.5, 1.5, 1.5), 1.5],
    ['a nearly even scale', scaled(1.01, 1, 1), 1.01],
    ['an uneven scale along y', scaled(1, 1.5, 1), 1.5],
    ['an uneven scale along z', scaled(1, 1, 1.5), 1.5],
    ['a shear of x and y', SHEARS.xy, Math.sqrt(1.6)],
    ['a shear of y and z', SHEARS.yz, Math.sqrt(1.6)],
    ['a shear of z and x', SHEARS.zx, Math.sqrt(1.6)],
  ])('holds the mesh through %s, and grows no more than it', (_, to, stretch) => {
    const { mesh, radius, moveTo } = skinnedBox();
    moveTo(to);
    expectHeld(mesh);
    expect(mesh.boundingSphere!.radius).toBeCloseTo(radius * stretch, 5);
  });

  it('holds the mesh from a mirrored, turned and sheared frame to another', () => {
    const { mesh, moveTo } = skinnedBox(
      scaled(-1, 1, 1)
        .multiply(turned(1, 2, 3))
        .multiply(SHEARS.yz)
    );
    moveTo(
      moved(4)
        .multiply(turned(3, 1, 2))
        .multiply(SHEARS.xy)
    );
    expectHeld(mesh);
  });

  it('adds up nothing over many small turns below an uneven scale', () => {
    const { mesh, radius, moveTo } = skinnedBox();
    for (let step = 1; step <= 1000; step++)
      moveTo(scaled(1.5, 1, 1).multiply(turned(0, 0, (step / 1000) * (Math.PI / 2))));
    expectHeld(mesh);
    expect(mesh.boundingSphere!.radius).toBeCloseTo(radius * 1.5, 5);
  });

  it('comes back to the size of the mesh after an uneven scale', () => {
    const { mesh, radius, moveTo } = skinnedBox();
    moveTo(scaled(1.5, 1, 1));
    moveTo(turned(1, 2, 3));
    expectHeld(mesh);
    expect(mesh.boundingSphere!.radius).toBeCloseTo(radius, 5);
  });

  it.each([
    ['at scale 0', scaled(0, 0, 0)],
    ['almost flat', scaled(1, 0.01, 1)],
    ['at less than half its size', scaled(0.4, 0.4, 0.4)],
  ])('drops a sphere that three computed %s once the mesh has its size', (_, first) => {
    const { mesh, moveTo } = skinnedBox(first);
    moveTo(AT_REST);
    expect(mesh.boundingSphere).toBeNull();
  });

  it('drops the sphere of a flat mesh that moves and stays flat', () => {
    const { mesh, moveTo } = skinnedBox(FLAT_BY_ROUNDING);
    moveTo(turned(0, 0, 0.5).multiply(FLAT_BY_ROUNDING));
    expect(mesh.boundingSphere).toBeNull();
  });

  it('asks for no new sphere while the mesh moves at scale 0', () => {
    const { mesh, moveTo } = skinnedBox(scaled(0, 0, 0));
    moveTo(moved(5).multiply(scaled(0, 0, 0)));
    expect(mesh.boundingSphere).not.toBeNull();
  });

  it('moves a sphere that a host computes again', () => {
    const { mesh, radius, moveTo } = skinnedBox();
    moveTo(turned(1, 0, 0));
    mesh.geometry.getAttribute('position').applyMatrix4(scaled(2, 2, 2));
    mesh.computeBoundingSphere();
    moveTo(turned(2, 0, 0));
    expectHeld(mesh);
    expect(mesh.boundingSphere!.radius).toBeGreaterThan(radius * 1.5);
  });

  it('drops the box', () => {
    const { mesh, moveTo } = skinnedBox();
    mesh.computeBoundingBox();
    moveTo(moved(1));
    expect(mesh.boundingBox).toBeNull();
  });

  it('leaves a mesh that three has not sorted yet without a sphere (edge case)', () => {
    const { mesh, moveTo } = skinnedBox();
    Object.assign(mesh, { boundingSphere: null });
    moveTo(moved(1));
    expect(mesh.boundingSphere).toBeNull();
  });
});
