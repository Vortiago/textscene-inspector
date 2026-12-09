import { describe, expect, it } from 'vitest';
import { templateText } from './templateText';
import { TEMPLATE_FILES } from './templateFiles.generated';

const callsOf = (text: string, name: string) => text.split(`${name}(`).length - 1;

describe('templateText', () => {
  it("reads canvas.glsl's PCF5 and PCF13 taps as one call in a loop", () => {
    const text = templateText('canvas.glsl')!;

    expect([
      callsOf(TEMPLATE_FILES['canvas.glsl']!, 'texture_shadow'),
      callsOf(text, 'texture_shadow'),
    ]).toEqual([19, 2]);
  });

  it('reads every light projector through its own texture, as Godot samples it with its own sampler', () => {
    const count = (text: string, sample: string) => text.split(sample).length - 1;
    const godot = TEMPLATE_FILES['scene_forward_lights_inc.glsl']!;
    const text = templateText('scene_forward_lights_inc.glsl')!;

    expect(count(text, 'sampler2D(light_projector_atlas, light_projector_sampler)')).toBe(
      count(godot, 'sampler2D(decal_atlas_srgb, light_projector_sampler)')
    );
  });

  it.each([
    'forward_clustered/scene_forward_clustered_inc.glsl',
    'forward_mobile/scene_forward_mobile_inc.glsl',
  ])('%s declares the texture a light projector reads', (path) => {
    expect(templateText(path)).toContain('uniform texture2D light_projector_atlas;');
  });

  it("keeps canvas_uniforms_inc.glsl's line count, so a fault cites Godot's line", () => {
    const lines = (text: string) => text.split('\n').length;

    expect(lines(templateText('canvas_uniforms_inc.glsl')!)).toBe(
      lines(TEMPLATE_FILES['canvas_uniforms_inc.glsl']!)
    );
  });

  it('reads a template no edit touches as Godot wrote it', () => {
    expect(templateText('canvas_occlusion.glsl')).toBe(TEMPLATE_FILES['canvas_occlusion.glsl']);
  });
});
