// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import { toneMapDraw } from './toneMapDraw.js';

describe('toneMapDraw', () => {
  it('builds tonemap.glsl with its push constants and its five samplers', () => {
    const draw = toneMapDraw({ usesBicubicGlow: false, usesOneDimensionalLut: false });
    generatedMaterialProgram(draw.mesh.material);
    expect([...draw.uniforms.keys()]).toEqual(
      expect.arrayContaining(['params.flags', 'params.tonemapper', 'params.glow_levels', 'params.exposure'])
    );
    expect([...draw.textures.keys()].sort()).toEqual([
      'glow_map',
      'source_auto_exposure',
      'source_color',
      'source_color_correction',
      'source_glow',
    ]);
  });

  it('reads the colour correction as a 2D texture under USE_1D_LUT', () => {
    const lut = toneMapDraw({ usesBicubicGlow: false, usesOneDimensionalLut: true });
    const volume = toneMapDraw({ usesBicubicGlow: false, usesOneDimensionalLut: false });
    expect(lut.textures.get('source_color_correction')!.value.isData3DTexture).not.toBe(true);
    expect(volume.textures.get('source_color_correction')!.value.isData3DTexture).toBe(true);
  });
});
