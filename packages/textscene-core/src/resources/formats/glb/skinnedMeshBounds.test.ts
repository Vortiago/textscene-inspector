import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { moveSkinnedBounds } from './skinnedMeshBounds';

const AT_REST = new THREE.Matrix4();
const TRIANGLE = [0, 0, 0, 1, 0, 0, 0, 3, 0];

/** A skinned triangle on one bone, with the sphere that three gives it where the bone stands first. */
function culledTriangle() {
  const bone = new THREE.Bone();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(TRIANGLE, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(12), 4));
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4)
  );
  const mesh = new THREE.SkinnedMesh(geometry);
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bind(new THREE.Skeleton([bone]), new THREE.Matrix4());
  mesh.computeBoundingSphere();
  let from = AT_REST;
  return {
    mesh,
    moveTo(to: THREE.Matrix4) {
      bone.matrixWorld.copy(to);
      moveSkinnedBounds(mesh, from, to);
      from = to;
    },
  };
}

function computedSphere(mesh: THREE.SkinnedMesh): THREE.Sphere {
  const fresh = mesh.clone();
  fresh.boundingSphere = null;
  fresh.computeBoundingSphere();
  return fresh.boundingSphere!;
}

function expectComputed(mesh: THREE.SkinnedMesh) {
  const { center, radius } = computedSphere(mesh);
  expect(mesh.boundingSphere!.center.distanceTo(center)).toBeCloseTo(0);
  expect(mesh.boundingSphere!.radius).toBeCloseTo(radius);
}

/** Expects the sphere to hold each vertex of the mesh where the bone stands now. */
function expectHeld(mesh: THREE.SkinnedMesh) {
  const { center, radius } = mesh.boundingSphere!;
  for (let i = 0; i < TRIANGLE.length / 3; i++)
    expect(mesh.getVertexPosition(i, new THREE.Vector3()).distanceTo(center)).toBeLessThan(radius + 1e-6);
}

const turned = (angle: number) => new THREE.Matrix4().makeRotationZ(angle);
const SHEAR = new THREE.Matrix4().set(1, 0.6, 0, 0, 0, 0.8, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
const scaled = (x: number, y: number, z: number) => new THREE.Matrix4().makeScale(x, y, z);

describe('moveSkinnedBounds', () => {
  it.each([
    ['a move', new THREE.Matrix4().makeTranslation(-20, 3, 0)],
    ['a turn', turned(1)],
    ['an even scale', scaled(2, 2, 2)],
    ['a mirror', scaled(-1, 1, 1)],
    ['a scale of 0', scaled(0, 0, 0)],
  ])('moves the sphere through %s', (_, to) => {
    const { mesh, moveTo } = culledTriangle();
    moveTo(to);
    expectComputed(mesh);
  });

  it('holds the sphere on the mesh through several moves', () => {
    const { mesh, moveTo } = culledTriangle();
    for (const angle of [1, 2, 3]) moveTo(turned(angle));
    expectComputed(mesh);
  });

  it.each([
    ['an uneven scale', scaled(2, 1, 1)],
    ['a shear that keeps the length of each axis', SHEAR],
  ])('grows the sphere to hold the mesh through %s', (_, to) => {
    const { mesh, moveTo } = culledTriangle();
    moveTo(to);
    expectHeld(mesh);
  });

  it('holds the mesh where small turns below an uneven scale add up', () => {
    const { mesh, moveTo } = culledTriangle();
    const stretched = (angle: number) => scaled(9, 1, 1).multiply(turned(angle));
    moveTo(stretched(0));
    mesh.computeBoundingSphere();
    for (let step = 1; step <= 1000; step++) moveTo(stretched((step / 1000) * (Math.PI / 2)));
    expectHeld(mesh);
  });

  it('comes back to the size of the mesh after an uneven scale', () => {
    const { mesh, moveTo } = culledTriangle();
    moveTo(scaled(2, 1, 1));
    moveTo(turned(1));
    expectComputed(mesh);
  });

  it('drops a sphere that three first computes at scale 0, which tells no size', () => {
    const { mesh, moveTo } = culledTriangle();
    mesh.boundingSphere = null;
    moveTo(scaled(0, 0, 0));
    mesh.computeBoundingSphere();
    moveTo(AT_REST);
    expect(mesh.boundingSphere).toBeNull();
  });

  it('moves a sphere that a host computes again', () => {
    const { mesh, moveTo } = culledTriangle();
    moveTo(turned(1));
    mesh.geometry.getAttribute('position').setX(1, 5);
    mesh.computeBoundingSphere();
    moveTo(turned(2));
    expectComputed(mesh);
  });

  it('drops the box, which three computes again on demand', () => {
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
