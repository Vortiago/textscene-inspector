import { expect, it } from 'vitest';
import * as THREE from 'three';
import * as pairing from '../../packages/textscene-core/src/shaders/spatial/positionalLights.ts';
import { lightAt } from '../../packages/textscene-core/src/shaders/spatial/positionalLights.testkit.ts';
import { lightPairSteps } from './lightPairs.mjs';

it('runs the prepared pair benchmark against the renderer and follows changes between frames', () => {
  const key = lightAt(0, 0, 0);
  let reads = 0;
  const lights = [key, lightAt(0, 0, 0)];
  // Count reads of the source list. A prepared draw pairs each box with the saved candidates.
  Object.defineProperty(lights, 0, {
    get() {
      reads++;
      return key;
    },
  });
  const surface = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
  const steps = lightPairSteps(THREE, pairing, lights, [surface, surface.clone(), surface.clone()]);
  const plain = steps.next().value.step();
  const mixed = steps.next().value.step;
  reads = 0;
  const direct = mixed();
  const directReads = reads;
  const prepared = steps.next().value.step;

  expect(plain).toBe(0);
  expect(direct).toBeGreaterThan(plain);
  reads = 0;
  expect(prepared()).toBe(direct);
  expect(reads).toBeGreaterThan(0);
  expect(reads).toBeLessThan(directReads);
  surface.translate(new THREE.Vector3(20, 0, 0));
  expect(prepared()).toBeLessThan(direct);
  expect(prepared()).toBe(mixed());
});
