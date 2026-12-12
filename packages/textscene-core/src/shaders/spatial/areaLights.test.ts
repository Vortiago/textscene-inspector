import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { TextureNode } from 'three/webgpu';
import { PackedSpecialisation1Bit } from '../../godot/rendering/sceneSpecialisation.js';
import { Specialisation } from '../template/specialisation.js';
import { placeholderOf } from '../template/placeholderTextures.js';
import { bindAreaLightTextures, specialiseAreaLights } from './areaLights.js';
import { PACKED_1 } from './multiMesh.js';

const AREA_BIT = PackedSpecialisation1Bit.CLUSTER_HAS_AREA_LIGHT;

function packedWith(bits: number): Map<string, Specialisation> {
  return new Map([[PACKED_1, new Specialisation('uint', bits)]]);
}

describe('cluster_has_area_light', () => {
  it('sets the bit for a render that shows an area light, beside the MultiMesh bits', () => {
    const specialisations = packedWith(PackedSpecialisation1Bit.MULTIMESH);
    specialiseAreaLights(specialisations, true);
    expect(specialisations.get(PACKED_1)!.value).toBe(PackedSpecialisation1Bit.MULTIMESH | AREA_BIT);
  });

  it('clears the bit for a render with none, so its program folds the area loop away', () => {
    const specialisations = packedWith(PackedSpecialisation1Bit.MULTIMESH | AREA_BIT);
    specialiseAreaLights(specialisations, false);
    expect(specialisations.get(PACKED_1)!.value).toBe(PackedSpecialisation1Bit.MULTIMESH);
  });
});

describe('the textures of the area lights', () => {
  const node = () => ({ value: null }) as unknown as TextureNode;

  it('binds the atlas and both tables of a render with an area light', () => {
    const textures = new Map([
      ['area_light_atlas', node()],
      ['ltc_lut1', node()],
      ['ltc_lut2', node()],
    ]);
    const [atlas, lut1, lut2] = [new THREE.Texture(), new THREE.Texture(), new THREE.Texture()];
    bindAreaLightTextures(textures, { atlas, lut1, lut2 });
    expect([...textures.values()].map((texture) => texture.value)).toEqual([atlas, lut1, lut2]);
  });

  it('binds placeholders for a render with none', () => {
    const textures = new Map([['ltc_lut1', node()]]);
    bindAreaLightTextures(textures, undefined);
    expect(textures.get('ltc_lut1')!.value).toBe(placeholderOf('texture2D'));
  });
});
