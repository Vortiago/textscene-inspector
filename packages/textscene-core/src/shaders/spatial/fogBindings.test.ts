import * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { fogVolumeTextureNode } from '../pipeline/fogVolumeTextureNode.js';
import type { SkyVolumetricFog } from '../sky/skyBindings.js';
import { EFFECT_SPECIALISATIONS } from './effectSpecialisations.js';
import { bindVolumetricFog, VOLUMETRIC_FOG_BINDINGS } from './fogBindings.js';
import type { SpatialScene } from './spatialBindings.js';
import type { SpecialisedRender } from './packedSpecialisation.js';

const volume = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);
const FOG: SkyVolumetricFog = {
  volume,
  inverseLength: 1 / 64,
  inverseDetailSpread: 0.5,
  skyAffect: 1,
  isLegacyBlending: false,
};

const enabledIn = (render: Partial<SpecialisedRender>) =>
  EFFECT_SPECIALISATIONS.find(({ uniform }) => uniform.endsWith('.volumetric_fog_enabled'))!.value(
    render as SpecialisedRender
  );

describe('volumetric_fog_enabled (render_forward_clustered.cpp:721, 731)', () => {
  it('is on while the fog pass draws a volume for the render', () => {
    expect(enabledIn({ volumetricFog: FOG })).toBe(true);
  });

  it('is off while the fog pass draws none', () => {
    expect(enabledIn({})).toBe(false);
  });
});

describe('the volumetric fog members (render_forward_clustered.cpp:733-744)', () => {
  const values = (scene: Partial<SpatialScene>) =>
    VOLUMETRIC_FOG_BINDINGS.map(({ value }) => value(scene as SpatialScene));

  it('writes the inverse length and the inverse detail spread', () => {
    expect(values({ volumetricFog: FOG })).toEqual([1 / 64, 0.5]);
  });

  it('writes 1 for both with no fog (edge case)', () => {
    expect(values({})).toEqual([1, 1]);
  });
});

describe('bindVolumetricFog', () => {
  const textures = () => new Map<string, TextureNode>([['volumetric_fog_texture', fogVolumeTextureNode()]]);

  it('binds the volume the fog pass integrated', () => {
    const bound = textures();
    bindVolumetricFog(bound, FOG);
    expect(bound.get('volumetric_fog_texture')!.value).toBe(volume);
  });

  it('leaves a program that reads no volume alone', () => {
    expect(() => bindVolumetricFog(new Map(), FOG)).not.toThrow();
  });
});
