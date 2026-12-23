import { expect, it } from 'vitest';
import * as THREE from 'three';
import { appendSurfaceLods } from '../../meshes/surfaceLods.js';
import { primitiveBox, primitiveVertexSubset } from './primitiveBounds.js';
import { usedVertices } from './usedVertices.js';

function triangle() {
  const geometry = new THREE.BufferGeometry();
  const positions = [0, 0, 0, 1, 0, 0, 0, 0, -80, 0, 1, 0];
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex([3, 0, 1]);
  geometry.computeBoundingBox();
  return geometry;
}

it('leaves indexed geometry without positions out of the box', () => {
  const geometry = new THREE.BufferGeometry().setIndex([0, 1, 2]);
  expect(primitiveBox(geometry).isEmpty()).toBe(true);
  expect(primitiveVertexSubset(geometry)).toBeNull();
});

it('bounds each primitive of one shared position accessor by its own indices', () => {
  const near = triangle();
  const far = new THREE.BufferGeometry().setAttribute('position', near.getAttribute('position'));
  far.setIndex([0, 1, 2]);
  expect(primitiveVertexSubset(near)).toEqual(Int32Array.of(0, 1, 3));
  expect(primitiveBox(near).min.z).toBe(0);
  expect(primitiveBox(far).min.z).toBe(-80);
  expect(near.boundingBox?.min.z).toBe(-80);
});

it('reuses the import selection across LOD generation and later instances', () => {
  const geometry = triangle();
  const kept = usedVertices(geometry.getIndex()!.array, 4);
  primitiveVertexSubset(geometry, kept);
  appendSurfaceLods(geometry, [[{ edgeLength: 1, indices: [1, 0, 3] }]], [0]);
  expect(primitiveVertexSubset(geometry)).toBe(kept.sources);
  expect(primitiveBox(geometry).min.z).toBe(0);
  expect(primitiveBox(geometry)).toBe(primitiveBox(geometry));
});

it('keeps the original box when all positions belong to the primitive', () => {
  const geometry = triangle();
  geometry.setIndex([3, 0, 1, 3, 1, 2]);
  expect(primitiveVertexSubset(geometry)).toBeNull();
  expect(primitiveBox(geometry)).toBe(geometry.boundingBox);
  const expanded = geometry.toNonIndexed();
  expect(primitiveVertexSubset(expanded)).toBeNull();
  expect(primitiveBox(expanded).min.z).toBe(-80);
});

it('includes the used blend shape positions and ignores an unused offset', () => {
  const geometry = triangle();
  geometry.morphTargetsRelative = true;
  const offsets = [0, 0, 0, 3, 0, 0, 100, 0, 0, 0, -5, 0];
  geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(offsets, 3)];
  const box = primitiveBox(geometry);
  expect(box.min.toArray()).toEqual([0, -4, 0]);
  expect(box.max.toArray()).toEqual([4, 1, 0]);
});
