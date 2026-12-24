import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { moveSkinnedBounds } from './skinnedMeshBounds';

const AT_REST = new THREE.Matrix4();
/** The first two are the ends of the longest line, along the axis that {@link SHEAR} lengthens most. */
const VERTICES = [-1, -1, 0, 1, 1, 0, -1, 1, 0];
const RADIUS = Math.SQRT2;

/** A skinned triangle on one bone, with the sphere that three gives it where the bone stands first. */
function culledTriangle(first = AT_REST) {
  const bone = new THREE.Bone();
  bone.matrixWorld.copy(first);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(VERTICES, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(12), 4));
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4)
  );
  const mesh = new THREE.SkinnedMesh(geometry);
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bind(new THREE.Skeleton([bone], [new THREE.Matrix4()]), new THREE.Matrix4());
  mesh.computeBoundingSphere();
  let from = first;
  return {
    mesh,
    moveTo(to: THREE.Matrix4) {
      bone.matrixWorld.copy(to);
      moveSkinnedBounds(mesh, from, to);
      from = to;
    },
  };
}

/** Expects a sphere of `radius` that holds each vertex of the mesh where the bone stands now. */
function expectHeld(mesh: THREE.SkinnedMesh, radius: number) {
  const { center, radius: held } = mesh.boundingSphere!;
  expect(held).toBeCloseTo(radius, 5);
  for (let i = 0; i < VERTICES.length / 3; i++)
    expect(mesh.getVertexPosition(i, new THREE.Vector3()).distanceTo(center)).toBeLessThan(held + 1e-6);
}

const turned = (angle: number) => new THREE.Matrix4().makeRotationZ(angle);
const scaled = (x: number, y: number, z: number) => new THREE.Matrix4().makeScale(x, y, z);
const moved = (x: number) => new THREE.Matrix4().makeTranslation(x, 0, 0);
/** Each axis keeps its length 1, and the line at 45 degrees grows by the root of 1.6. */
const SHEAR = new THREE.Matrix4().set(1, 0.6, 0, 0, 0, 0.8, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);

const tilted = (angle: number) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(angle, 0.7, 0.2));
/** Its determinant is a rounding remainder, not 0, and its inverse gives a step of a likely size. */
const FLAT_BY_ROUNDING = tilted(0.1)
  .multiply(scaled(1, 0, 1))
  .multiply(tilted(0.9));

describe('moveSkinnedBounds', () => {
  it.each([
    ['a move', moved(-20), 1],
    ['a turn', turned(1), 1],
    ['a mirror', scaled(-1, 1, 1), 1],
    ['an even scale', scaled(2, 2, 2), 2],
    ['a nearly even scale', scaled(1.01, 1, 1), 1.01],
    ['an uneven scale', scaled(2, 1, 1), 2],
    ['a shear that keeps the length of each axis', SHEAR, Math.sqrt(1.6)],
  ])('holds the mesh through %s', (_, to, stretch) => {
    const { mesh, moveTo } = culledTriangle();
    moveTo(to);
    expectHeld(mesh, RADIUS * stretch);
  });

  it('adds up nothing over many small turns below an uneven scale', () => {
    const { mesh, moveTo } = culledTriangle();
    for (let step = 1; step <= 1000; step++)
      moveTo(scaled(3, 1, 1).multiply(turned((step / 1000) * (Math.PI / 2))));
    expectHeld(mesh, RADIUS * 3);
  });

  it('comes back to the size of the mesh after an uneven scale', () => {
    const { mesh, moveTo } = culledTriangle();
    moveTo(scaled(2, 1, 1));
    moveTo(turned(1));
    expectHeld(mesh, RADIUS);
  });

  it.each([
    ['at scale 0', scaled(0, 0, 0)],
    ['almost flat', scaled(1, 0.01, 1)],
    ['flat, with a turn above and below the scale', FLAT_BY_ROUNDING],
  ])('drops a sphere that three computed %s once the mesh has its size', (_, first) => {
    const { mesh, moveTo } = culledTriangle(first);
    moveTo(AT_REST);
    expect(mesh.boundingSphere).toBeNull();
  });

  it('drops the sphere of a flat mesh that moves and stays flat', () => {
    const { mesh, moveTo } = culledTriangle(FLAT_BY_ROUNDING);
    moveTo(turned(0.5).multiply(FLAT_BY_ROUNDING));
    expect(mesh.boundingSphere).toBeNull();
  });

  it('asks for no new sphere while the mesh moves at scale 0', () => {
    const { mesh, moveTo } = culledTriangle(scaled(0, 0, 0));
    moveTo(moved(5).multiply(scaled(0, 0, 0)));
    expect(mesh.boundingSphere).not.toBeNull();
  });

  it('moves a sphere that a host computes again', () => {
    const { mesh, moveTo } = culledTriangle();
    moveTo(turned(1));
    mesh.geometry.getAttribute('position').setXYZ(2, 0, 0, 0).setXYZ(0, -2, -2, 0).setXYZ(1, 2, 2, 0);
    mesh.computeBoundingSphere();
    moveTo(turned(2));
    expectHeld(mesh, RADIUS * 2);
  });

  it('drops the box', () => {
    const { mesh, moveTo } = culledTriangle();
    mesh.computeBoundingBox();
    moveTo(turned(1));
    expect(mesh.boundingBox).toBeNull();
  });

  it('leaves a mesh that three has not culled yet without a sphere (edge case)', () => {
    const { mesh, moveTo } = culledTriangle();
    mesh.boundingSphere = null;
    moveTo(turned(1));
    expect(mesh.boundingSphere).toBeNull();
  });
});
