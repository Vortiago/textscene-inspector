import { expect } from 'vitest';
import * as THREE from 'three';
import { createGLBMesh } from '../glbProcessing';
import { NO_SIDECAR } from './noSidecar';
import { surfaceGlb, type SurfaceGlb } from './surfaceGlb.mjs';

/** A +Z quad whose U runs along +X, and whose V runs down, as glTF's does. */
export const QUAD: SurfaceGlb = {
  positions: [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
  normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
  uvs: [0, 1, 1, 1, 1, 0, 0, 0],
  indices: [0, 1, 2, 0, 2, 3],
};

export async function importedGeometry(
  surface: SurfaceGlb,
  options = NO_SIDECAR
): Promise<THREE.BufferGeometry> {
  return (await importedSurface(surface, options)).geometry;
}

export function lanesOf(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined) {
  if (!attribute) throw new Error('expected an attribute, found none');
  return Array.from({ length: attribute.count * attribute.itemSize }, (_, lane) =>
    attribute.getComponent(Math.floor(lane / attribute.itemSize), lane % attribute.itemSize)
  );
}

export function expectLanes(ours: number[], godot: number[]) {
  expect(ours).toHaveLength(godot.length);
  ours.forEach((lane, index) => expect(lane).toBeCloseTo(godot[index]!, 4));
}

/** The mesh `surfaceGlb(surface)` imports as. */
export async function importedSurface(surface: SurfaceGlb, options = NO_SIDECAR): Promise<THREE.Mesh> {
  const root = await createGLBMesh(surfaceGlb(surface), options);
  let mesh: THREE.Mesh | undefined;
  root.traverse((object) => (mesh ??= object instanceof THREE.Mesh ? object : undefined));
  if (!mesh) throw new Error('expected the GLB to import a mesh, found none');
  return mesh;
}
