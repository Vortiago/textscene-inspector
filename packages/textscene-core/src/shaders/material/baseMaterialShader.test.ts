import { describe, expect, it, vi } from 'vitest';
import { real } from '../../godot/variant/value/variant.js';
import { parsedShader } from '../language/parseShader.js';
import { everyExpressionIn, isCall } from '../language/treeWalk.js';
import { baseMaterialSurface, CACHED_TEXTS, generatedMaterial } from './baseMaterialShader.js';
import * as renderModes from './renderModes.js';

vi.mock('./renderModes.js', { spy: true });

const NO_TEXTURES = {};
const codeOf = (materialClass: 'StandardMaterial3D' | 'ORMMaterial3D', properties: Record<string, string>) =>
  baseMaterialSurface(materialClass, properties, NO_TEXTURES).code;
const writes = () => vi.mocked(renderModes.renderModes).mock.calls.length;

describe('the vertices of a generated proximity fade', () => {
  const fade = { proximity_fade_enabled: 'true' };

  it('reads the nearest depth at this fragment and level zero', () => {
    const { surface, depthVertex } = generatedMaterial('StandardMaterial3D', fade, NO_TEXTURES);
    expect(depthVertex).toBe('mesh');
    const { tree } = parsedShader(surface.code);
    const depth = tree.uniforms.filter((uniform) => uniform.hint === 'hint_depth_texture');
    expect(depth).toMatchObject([{ filter: 'filter_nearest', repeat: 'repeat_disable' }]);
    const calls = tree.functions.flatMap(({ body }) => [...everyExpressionIn(body)].filter(isCall));
    const samples = calls.filter(
      ({ operands: [sampler] }) => sampler?.kind === 'variable' && sampler.name === depth[0]!.name
    );
    expect(samples).toMatchObject([
      { rname: 'textureLod', operands: [{ name: depth[0]!.name }, { name: 'SCREEN_UV' }, { values: [0] }] },
    ]);
  });

  it('keeps the billboard scale only when the material asks for it', () => {
    const billboard = { ...fade, billboard_mode: '1' };
    const scaled = { ...billboard, billboard_keep_scale: 'true' };
    expect(generatedMaterial('ORMMaterial3D', billboard, NO_TEXTURES).depthVertex).toBe('billboard');
    expect(generatedMaterial('ORMMaterial3D', scaled, NO_TEXTURES).depthVertex).toBe('scaled-billboard');
  });

  it('requires a local read on a known vertex path', () => {
    for (const properties of [
      {},
      { ...fade, refraction_enabled: 'true' },
      { ...fade, billboard_mode: '2' },
      { ...fade, billboard_mode: '3' },
      { ...fade, grow: 'true' },
    ]) {
      expect(generatedMaterial('StandardMaterial3D', properties, NO_TEXTURES).depthVertex).toBeUndefined();
    }
  });
});

describe('baseMaterialSurface', () => {
  it('writes one text for one key, as Godot caches one shader per material key', () => {
    const first = codeOf('StandardMaterial3D', { rim_enabled: 'true', rim: '0.2' });
    const before = writes();

    const second = codeOf('StandardMaterial3D', { rim_enabled: 'true', rim: '0.9' });

    expect(second).toBe(first);
    expect(writes()).toBe(before);
  });

  it('writes another text for another key', () => {
    const rim = codeOf('StandardMaterial3D', { rim_enabled: 'true' });

    expect(codeOf('ORMMaterial3D', { rim_enabled: 'true' })).not.toBe(rim);
  });

  it('writes a key again once more than the bound of other keys were read after it', () => {
    codeOf('StandardMaterial3D', { clearcoat_enabled: 'true' });
    for (let cullMode = 0; cullMode < CACHED_TEXTS; cullMode++)
      codeOf('StandardMaterial3D', { cull_mode: String(cullMode + 10), stencil_reference: String(cullMode) });
    const before = writes();

    codeOf('StandardMaterial3D', { clearcoat_enabled: 'true' });

    expect(writes()).toBe(before + 1);
  });

  it("writes nothing for an enum value Godot's switch has no case for", () => {
    const text = codeOf('StandardMaterial3D', { blend_mode: '9', cull_mode: '9' });

    expect(text).toContain('render_mode , depth_draw_opaque, diffuse_burley');
  });

  it('writes no filter for a texture filter past the last one, as Godot does', () => {
    const text = codeOf('StandardMaterial3D', { texture_filter: '6' });

    expect(text).toContain('uniform sampler2D texture_albedo : source_color, , repeat_enable;');
  });

  it("gives each parameter the value the material's file sets", () => {
    const { parameters } = baseMaterialSurface('StandardMaterial3D', { roughness: '0.25' }, NO_TEXTURES);

    expect(parameters.roughness).toEqual(real(0.25));
  });

  it.each(['StandardMaterial3D', 'ORMMaterial3D'] as const)(
    'uses unitless emission by default and nits on request for %s',
    (type) => {
      const properties = {
        emission_enabled: 'true',
        emission_energy_multiplier: '1.5',
        emission_intensity: '200',
      };
      const ordinary = baseMaterialSurface(type, properties, NO_TEXTURES);
      const physical = baseMaterialSurface(type, properties, NO_TEXTURES, true);

      expect(ordinary.parameters.emission_energy).toEqual(real(1.5));
      expect(physical.parameters.emission_energy).toEqual(real(300));
      expect(physical.code).toBe(ordinary.code);
    }
  );

  it('names each texture by its sampler parameter', () => {
    const albedo = { name: 'albedo' };

    const { textures } = baseMaterialSurface('StandardMaterial3D', {}, { albedo_texture: albedo });

    expect(textures).toEqual({ texture_albedo: albedo });
  });
});
