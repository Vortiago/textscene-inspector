import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CasterVolume, setCasterBounds } from './casterVolume.js';

function surface(x = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry());
  mesh.onBeforeShadow = () => {};
  mesh.matrixWorld.makeTranslation(x, 0, 0);
  return mesh;
}

const volume = () => new CasterVolume().setFromProjectionMatrix(new THREE.Matrix4());

describe('setCasterBounds', () => {
  it('tests the whole instance, even when the draw lies outside the split', () => {
    const mesh = surface(4);
    const instance = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(5, 1, 1));
    const split = volume();
    expect(split.intersectsObject(mesh)).toBe(false);
    setCasterBounds(mesh.onBeforeShadow, { worldBox: (out) => out.copy(instance) });
    expect(split.intersectsObject(mesh)).toBe(true);
    instance.translate(new THREE.Vector3(6, 0, 0));
    expect(split.intersectsObject(mesh)).toBe(false);
  });

  it('falls back to the draw for a missing or empty instance box (edge case)', () => {
    const visible = surface();
    const outside = surface(5);
    setCasterBounds(visible.onBeforeShadow, {});
    setCasterBounds(outside.onBeforeShadow, { worldBox: (out) => out.makeEmpty() });
    const split = volume();
    expect(split.intersectsObject(visible)).toBe(true);
    expect(split.intersectsObject(outside)).toBe(false);
  });

  it('shares the selection across splits of one pass and rechecks it after a move', () => {
    const mesh = surface();
    const instance = new THREE.Box3(new THREE.Vector3(2, 0, 0), new THREE.Vector3(3, 1, 1));
    const worldBox = vi.fn((out: THREE.Box3) => out.copy(instance));
    setCasterBounds(mesh.onBeforeShadow, { worldBox });
    const splits = { pass: 1, slotsFor: (box: THREE.Box3) => (box.min.x > 0 ? 1 : 2) };
    const near = new CasterVolume(splits, 1);
    const far = new CasterVolume(splits, 2);
    expect([near.intersectsObject(mesh), far.intersectsObject(mesh)]).toEqual([true, false]);
    expect(worldBox).toHaveBeenCalledTimes(1);
    instance.translate(new THREE.Vector3(-5, 0, 0));
    splits.pass++;
    expect([near.intersectsObject(mesh), far.intersectsObject(mesh)]).toEqual([false, true]);
    expect(worldBox).toHaveBeenCalledTimes(2);
  });
});
