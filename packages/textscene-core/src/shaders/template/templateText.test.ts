import { describe, expect, it } from 'vitest';
import { templateText } from './templateText';
import { TEMPLATE_FILES } from './templateFiles.generated';

const callsOf = (text: string, name: string) => text.split(`${name}(`).length - 1;

describe('templateText', () => {
  it('reads the shadow depth at level zero when adjacent pixels take different lighting paths', () => {
    const text = templateText('canvas.glsl')!;
    const shadow = 'sampler2D(shadow_atlas_texture, shadow_sampler), unit_p.xy';
    expect(text).toContain(`textureLod(${shadow}, 0.0).r`);
    expect(text).not.toContain(`texture(${shadow})`);
  });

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

  it.each(['light_data_inc.glsl', 'forward_clustered/scene_forward_clustered_inc.glsl'])(
    "keeps %s's line count beside 4.7.2's area light, so a fault cites Godot's line",
    (path) => {
      const lines = (text: string) => text.split('\n').length;

      expect(lines(templateText(path)!)).toBe(lines(TEMPLATE_FILES[path]!));
    }
  );

  it('gates just the decal block and keeps the line of its offset calculation', () => {
    const file = 'forward_clustered/scene_forward_clustered.glsl';
    const text = templateText(file)!;
    const offset = (code: string) =>
      code.split('\n').findIndex((line) => line.includes('uint cluster_decal_offset'));
    expect(text.match(/if \(sc_draws_decals\)/g)).toHaveLength(1);
    expect(text).toContain('if (sc_draws_decals) {\n\n\t\tuint cluster_decal_offset');
    expect(offset(text)).toBe(offset(TEMPLATE_FILES[file]!));
  });

  it('gates just the probe block and keeps the line of its first accumulator', () => {
    const file = 'forward_clustered/scene_forward_clustered.glsl';
    const text = templateText(file)!;
    const accumulator = (code: string) =>
      code.split('\n').findIndex((line) => line.includes('vec4 reflection_accum ='));
    expect(text.match(/if \(sc_draws_reflection_probes\)/g)).toHaveLength(1);
    expect(text).toContain('if (sc_draws_reflection_probes) {\n\n\t\tvec4 reflection_accum');
    expect(accumulator(text)).toBe(accumulator(TEMPLATE_FILES[file]!));
  });

  it("reads 4.7.2's area lights after the spot lights, ahead of the decals and the probes in the cluster", () => {
    const text = templateText('forward_clustered/scene_forward_clustered.glsl')!;
    const at = (part: string) => text.indexOf(part);

    expect(at('light_process_spot(light_index')).toBeGreaterThan(0);
    expect(at('light_process_spot(light_index')).toBeLessThan(at('light_process_area(light_index'));
    expect(callsOf(text, 'light_process_area')).toBe(1);
    expect(text.slice(at('light_process_area(light_index'))).toContain(
      '\t}\n#endif\n#endif\n\n#ifdef USE_SHADOW_TO_OPACITY'
    );
    expect(text).toContain(
      'cluster_decal_offset = cluster_offset + implementation_data.cluster_type_size * 3;'
    );
    expect(text).toContain(
      'cluster_reflection_offset = cluster_offset + implementation_data.cluster_type_size * 4;'
    );
  });

  it("includes 4.7.2's light_process_area past every function it calls", () => {
    expect(templateText('scene_forward_lights_inc.glsl')!.trimEnd()).toMatch(
      /#include "area_light_process_inc.glsl"$/
    );
    expect(templateText('area_light_process_inc.glsl')).toContain('void light_process_area(');
  });

  it('reads a template with no edits as bundled', () => {
    expect(templateText('canvas_occlusion.glsl')).toBe(TEMPLATE_FILES['canvas_occlusion.glsl']);
  });
});
