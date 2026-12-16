import { describe, expect, it, vi } from 'vitest';
import { DataTexture } from 'three';
import { NIL, real } from '../../godot/variant/value/variant.js';
import { treeOf } from '../language/parsedTree.testkit.js';
import { parameterVariants, replaceParameterValues, setParameterValues } from './materialParameters.js';
import { GODOT_SAMPLING } from './samplerState.js';
import { bindParameters } from './transpiledUniform.js';

const uniformsNamed = (...names: string[]) => new Map(names.map((name) => [name, { set: vi.fn() }]));

describe('setParameterValues', () => {
  it('writes each value to the uniform of its name', () => {
    const uniforms = uniformsNamed('roughness');

    setParameterValues(uniforms, { roughness: real(0.25) });

    expect(uniforms.get('roughness')!.set).toHaveBeenCalledWith(real(0.25));
  });

  it('ignores a value no uniform declares, as Godot does', () => {
    const uniforms = uniformsNamed('roughness');

    expect(() => setParameterValues(uniforms, { metallic: real(1) })).not.toThrow();
    expect(uniforms.get('roughness')!.set).not.toHaveBeenCalled();
  });
});

describe('replaceParameterValues', () => {
  const context = { sampling: GODOT_SAMPLING, usesLinearColors: false };

  it('resets omitted arrays and hinted samplers once while incremental edits leave them alone', () => {
    const uniforms = bindParameters(
      treeOf('uniform sampler2D base : hint_default_black; uniform sampler2D maps[3];'),
      context
    );
    const base = uniforms.get('base')!.textureNodes![0]!;
    const maps = uniforms.get('maps')!;
    const images = () => maps.textureNodes!.map((node) => node.value.image);
    const black = base.value;
    const white = images()[0];
    const first = new DataTexture(new Uint8Array([8, 0, 0, 255]), 1, 1);
    const next = new DataTexture(new Uint8Array([0, 8, 0, 255]), 1, 1);
    const write = vi.spyOn(maps, 'set');
    replaceParameterValues(uniforms, { base: first, maps: [null, first, null] });
    expect(base.value.image).toBe(first.image);
    expect(images()).toEqual([white, first.image, first.image]);
    const dispose = vi.fn();
    base.value.addEventListener('dispose', dispose);
    setParameterValues(uniforms, { base: next });
    expect(base.value.image).toBe(next.image);
    expect(images()).toEqual([white, first.image, first.image]);
    expect(dispose).not.toHaveBeenCalled();
    replaceParameterValues(uniforms, { maps: [next, null, first] });
    expect(base.value).toBe(black);
    expect(images()).toEqual([next.image, next.image, first.image]);
    replaceParameterValues(uniforms, {});
    expect(images()).toEqual([white, white, white]);
    expect(dispose).toHaveBeenCalledOnce();
    write.mockClear();
    replaceParameterValues(uniforms, {});
    expect(write).not.toHaveBeenCalled();
  });

  it('keeps independently bound values on another compile and skips global and instance slots', () => {
    const tree = treeOf(
      'shader_type spatial; uniform sampler2D image_tex; global uniform float project; instance uniform float item;'
    );
    const active = bindParameters(tree, context);
    const other = bindParameters(tree, context);
    const texture = new DataTexture();
    const project = vi.spyOn(active.get('project')!, 'set');
    const item = vi.spyOn(active.get('item')!, 'set');
    const separate = other.get('image_tex')!;
    separate.set(texture);
    replaceParameterValues(active, { image_tex: texture, project: real(2), item: real(1), unknown: NIL });
    replaceParameterValues(other, {});
    replaceParameterValues(active, {});
    expect(separate.textureNodes![0]!.value.image).toBe(texture.image);
    expect(active.get('image_tex')!.textureNodes![0]!.value.image).not.toBe(texture.image);
    expect(project).not.toHaveBeenCalled();
    expect(item).not.toHaveBeenCalled();
    replaceParameterValues(other, { image_tex: NIL });
    expect(separate.textureNodes![0]!.value.image).not.toBe(texture.image);
  });
});

describe('parameterVariants', () => {
  it('reads each value from its Variant text', () => {
    expect(parameterVariants({ tint: '0.5' })).toEqual({ tint: real(0.5) });
  });

  it('reads an unreadable text as NIL, which erases the value', () => {
    expect(parameterVariants({ tint: '' })).toEqual({ tint: NIL });
  });

  it('gives nothing for a material that sets no parameter', () => {
    expect(parameterVariants({})).toEqual({});
  });
});
