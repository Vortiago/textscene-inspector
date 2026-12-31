import * as THREE from 'three';
import type { DecalLook, DecalMap, DecalSource } from './decalOrder.js';

const RECT = { x: 0, y: 0, width: 1, height: 1 };

const LOOK: DecalLook = {
  size: { x: 2, y: 4, z: 2 },
  modulate: { r: 1, g: 1, b: 1, a: 1 },
  albedo_mix: 1,
  emission_energy: 1,
  normal_fade: 0,
  upper_fade: 0,
  lower_fade: 0,
  cull_mask: 0xfffff,
  distance_fade_enabled: false,
  distance_fade_begin: 40,
  distance_fade_length: 10,
  sorting_offset: 0,
};

export function decalAt(
  z: number,
  look: Partial<DecalLook> = {},
  maps: readonly DecalMap[] = ['albedo']
): DecalSource {
  return {
    matrixWorld: new THREE.Matrix4().makeTranslation(0, 0, z),
    look: { ...LOOK, ...look },
    mapRect: (map) => (maps.includes(map) ? RECT : null),
  };
}
