import { describe, expect, it } from 'vitest';
import { AlphaCutMode } from './alphaCut';
import { materialFor2dProperties, spriteTransparency, labelTransparency } from './materialFor2d';
import { Transparency } from './transparency';

const PLAIN = {
  shaded: false,
  transparency: Transparency.ALPHA,
  doubleSided: true,
  billboard: false,
  billboardY: false,
  msdf: false,
  noDepth: false,
  fixedSize: false,
  filter: 3,
  alphaAntialiasing: 0,
  textureRepeat: false,
};

describe('materialFor2dProperties', () => {
  it('writes the StandardMaterial3D that get_material_for_2d builds', () => {
    expect(materialFor2dProperties(PLAIN)).toEqual({
      shading_mode: '0',
      transparency: '1',
      cull_mode: '2',
      vertex_color_is_srgb: 'true',
      vertex_color_use_as_albedo: 'true',
      albedo_texture_msdf: 'false',
      no_depth_test: 'false',
      fixed_size: 'false',
      texture_repeat: 'false',
      alpha_antialiasing_mode: '0',
      texture_filter: '3',
    });
  });

  it('culls the back of a one-sided, shaded quad drawn per pixel', () => {
    const properties = materialFor2dProperties({ ...PLAIN, shaded: true, doubleSided: false });
    expect([properties.shading_mode, properties.cull_mode]).toEqual(['1', '0']);
  });

  it('keeps the scale of a billboard fixed on Y', () => {
    const properties = materialFor2dProperties({ ...PLAIN, billboard: true, billboardY: true });
    expect([properties.billboard_mode, properties.billboard_keep_scale]).toEqual(['2', 'true']);
  });
});

describe('the transparency of a 2D quad in 3D', () => {
  it('draws a sprite with no FLAG_TRANSPARENT opaque, whatever its cut', () => {
    expect(spriteTransparency(AlphaCutMode.HASH, false)).toBe(Transparency.DISABLED);
  });

  it.each([
    [AlphaCutMode.DISABLED, Transparency.ALPHA],
    [AlphaCutMode.DISCARD, Transparency.ALPHA_SCISSOR],
    [AlphaCutMode.OPAQUE_PREPASS, Transparency.ALPHA_DEPTH_PRE_PASS],
    [AlphaCutMode.HASH, Transparency.ALPHA_HASH],
  ])('turns the cut %i of a transparent sprite and of a label into transparency %i', (cut, transparency) => {
    expect([spriteTransparency(cut, true), labelTransparency(cut)]).toEqual([transparency, transparency]);
  });
});
