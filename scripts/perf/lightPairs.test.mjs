import { expect, it } from 'vitest';
import * as THREE from 'three';
import * as pairing from '../../packages/textscene-core/src/shaders/spatial/positionalLights.ts';
import { lightAt } from '../../packages/textscene-core/src/shaders/spatial/positionalLights.testkit.ts';
import { lightPairSteps } from './lightPairs.mjs';

it('runs the prepared pair benchmark against the renderer and follows changes between frames', () => {
  const lights = [lightAt(0, 0, 0), lightAt(0, 0, 0)];
  const surface = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
  const steps = lightPairSteps(THREE, pairing, lights, [surface]);
  const plain = steps.next().value.step();
  const direct = steps.next().value.step();
  const prepared = steps.next().value.step;

  expect(plain).toBe(0);
  expect(direct).toBeGreaterThan(plain);
  expect(prepared()).toBe(direct);
  surface.translate(new THREE.Vector3(20, 0, 0));
  expect(prepared()).toBe(0);
});
