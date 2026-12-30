import { it, expect } from 'vitest';
import * as THREE from 'three';
import { applyPhysicalLightUnits, importLightEnergies } from './importedLights';
import { setVisualLayers, visualLayersOf } from '../../../r3f/visualLayers';
import { skyLightEnergy } from '../../../r3f/sky/skyLight';

it('applies the project defaults to each imported light and restores the clone', () => {
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  const point = new THREE.PointLight();
  const spot = new THREE.SpotLight();
  const root = new THREE.Group().add(sun, point, spot);
  importLightEnergies(root);
  const restore = applyPhysicalLightUnits(
    new Map<THREE.Light, Record<string, string>>([
      [sun, {}],
      [point, {}],
      [spot, {}],
    ])
  );
  expect(sun.intensity).toBe(200000);
  expect(skyLightEnergy(sun)).toBe(200000);
  expect(sun.color.g).toBeLessThan(1);
  expect(point.intensity).toBe(1000 / (4 * Math.PI));
  expect(spot.intensity).toBe(1000 / Math.PI);
  restore();
  expect(sun.color.g).toBe(1);
  expect(sun.intensity).toBe(2 * Math.PI);
  expect(skyLightEnergy(sun)).toBe(2);
});

it('keeps the layers written to a sun while the project defaults apply', () => {
  const sun = new THREE.DirectionalLight();
  setVisualLayers(sun, 2);
  const restore = applyPhysicalLightUnits(new Map([[sun, {}]]));
  setVisualLayers(sun, 1);
  restore();
  expect(visualLayersOf(sun)).toBe(1);
});
