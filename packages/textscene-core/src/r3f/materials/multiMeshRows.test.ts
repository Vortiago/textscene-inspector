import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { shadowPassHooks, setShadowPassHooks } from '../../shaders/shadows/shadowPassHooks.js';
import { casterVersionOf } from '../../shaders/shadows/casterInputs.js';
import { multiMeshRowsOf, releaseMultiMeshRows, setMultiMeshRows } from './multiMeshRows';

const meshOf = (geometry: THREE.BufferGeometry) => new THREE.Mesh(geometry);

describe('multiMeshRowsOf', () => {
  it("answers the row texture that holds the geometry's instances", () => {
    const geometry = new THREE.BufferGeometry();
    setMultiMeshRows(geometry, Float32Array.of(1.5));
    const texture = multiMeshRowsOf(meshOf(geometry))!;
    expect(new Float32Array((texture.image as { data: Uint32Array }).data.buffer)[0]).toBe(1.5);
  });

  it('keeps one texture across writes of the same size, so a draw binds no new one', () => {
    const geometry = new THREE.BufferGeometry();
    setMultiMeshRows(geometry, Float32Array.of(1));
    const first = multiMeshRowsOf(meshOf(geometry));
    setMultiMeshRows(geometry, Float32Array.of(2));
    expect(multiMeshRowsOf(meshOf(geometry))).toBe(first);
  });

  it('invalidates a shadow when the row texture changes in place without an attribute upload', () => {
    const previous = shadowPassHooks();
    const geometry = new THREE.InstancedBufferGeometry();
    const mesh = meshOf(geometry);
    mesh.castShadow = true;
    setShadowPassHooks({ ...previous, instanceRows: multiMeshRowsOf });
    try {
      setMultiMeshRows(geometry, Float32Array.of(1));
      const before = casterVersionOf(mesh);
      expect(casterVersionOf(mesh)).toBe(before);
      setMultiMeshRows(geometry, Float32Array.of(2));
      expect(casterVersionOf(mesh)).toBeGreaterThan(before);
    } finally {
      releaseMultiMeshRows(geometry);
      setShadowPassHooks(previous);
    }
  });

  it('answers null for a geometry with no instances (error path)', () => {
    expect(multiMeshRowsOf(meshOf(new THREE.BufferGeometry()))).toBeNull();
  });

  it('frees the texture when the drawing part releases the geometry (edge)', () => {
    const geometry = new THREE.BufferGeometry();
    setMultiMeshRows(geometry, Float32Array.of(1));
    const dispose = vi.spyOn(multiMeshRowsOf(meshOf(geometry))!, 'dispose');
    releaseMultiMeshRows(geometry);
    expect([dispose.mock.calls.length, multiMeshRowsOf(meshOf(geometry))]).toEqual([1, null]);
  });

  it("keeps the texture when three's node handler disposes the geometry it still draws", () => {
    const geometry = new THREE.BufferGeometry();
    setMultiMeshRows(geometry, Float32Array.of(1));
    geometry.dispose();
    expect(multiMeshRowsOf(meshOf(geometry))).not.toBeNull();
  });
});
