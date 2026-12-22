import * as THREE from 'three';
import { DynamicBvh } from '../../godot/math/dynamicBvh.js';
import { isDirectionalLight } from '../../shaders/shadows/directional/lightLists.js';
import { lightBox, type PositionalLight } from '../../shaders/spatial/positionalLights.js';
import type { Writable } from '../../utils/writable.js';

/** Scratch of `rankRows`, overwritten by the next call. */
const tree = new DynamicBvh();
const box = new THREE.Box3();
const ranks: number[] = [];

/**
 * Ranks `rows` by the tree Godot fills last in the scene first. The suns of `lights` take a place in it too.
 * @perFrame renderer_scene_cull.cpp:531, 1747-1752
 */
export function rankRows(rows: readonly Writable<PositionalLight>[], lights: readonly THREE.Light[]): void {
  tree.clear();
  let row = rows.length;
  for (let index = lights.length - 1; index >= 0; index--) {
    const light = lights[index]!;
    if (isDirectionalLight(light)) box.max.copy(box.min.setFromMatrixPosition(light.matrixWorld));
    else lightBox(rows[--row]!, box);
    tree.insert(box.min, box.max);
  }
  tree.writeRanks(ranks);
  row = rows.length;
  for (let index = lights.length - 1; index >= 0; index--)
    if (!isDirectionalLight(lights[index]!)) rows[--row]!.pairingRank = ranks[lights.length - 1 - index]!;
}

/**
 * Writes to `counts` how many of `lights`, listed in scene order, precede each object from `object` down.
 * @perFrame
 */
export function countBefore(
  lights: readonly THREE.Light[],
  object: THREE.Object3D,
  counts: WeakMap<THREE.Object3D, number>,
  before = 0
): number {
  counts.set(object, before);
  let count = object === lights[before] ? before + 1 : before;
  const { children } = object;
  for (let index = 0; index < children.length; index++)
    count = countBefore(lights, children[index]!, counts, count);
  return count;
}
