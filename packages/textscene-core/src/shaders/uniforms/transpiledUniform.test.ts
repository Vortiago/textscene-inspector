import { describe, expect, it } from 'vitest';
import { ClampToEdgeWrapping, DataTexture, LinearMipmapLinearFilter, RepeatWrapping } from 'three';
import type { TextureNode } from 'three/webgpu';
import { textToVariant } from '../../godot/variant/reader/variantReader.js';
import { NIL } from '../../godot/variant/value/variant.js';
import { treeOf } from '../language/parsedTree.testkit.js';
import { parsedShader } from '../language/parseShader.js';
import { GODOT_SAMPLING } from './samplerState.js';
import { GlobalShaderUniforms } from './globalShaderUniforms.js';
import { bindParameters } from './transpiledUniform.js';
import { wordsOf } from './uniformNodes.testkit.js';

const CONTEXT = { usesLinearColors: false, sampling: GODOT_SAMPLING };

const parametersOf = (source: string) => bindParameters(treeOf(source), CONTEXT);

const sampledTexture = (source: string) => {
  const binding = parametersOf(source).get('s')!;
  const texture = new DataTexture(new Uint8Array(16), 2, 2);
  texture.mipmaps = [
    { data: new Uint8Array(16), width: 2, height: 2 },
    { data: new Uint8Array(4), width: 1, height: 1 },
  ];
  binding.set(texture);
  return (binding.value as TextureNode).value;
};

const sharesBuffer = (parameters: ReturnType<typeof parametersOf>) =>
  wordsOf(parameters.get('a')!.value!) === wordsOf(parameters.get('b')!.value!);

describe('bindParameters', () => {
  it('keeps two materials independent when their parsed declarations are shared', () => {
    const source = 'shader_type spatial;\nuniform int bands = 7;';
    const material = () => bindParameters(parsedShader(source).tree, CONTEXT).get('bands')!;
    const left = material();
    const right = material();
    expect(left.declaration).toBe(right.declaration);
    left.set(textToVariant('21'));
    expect(wordsOf(left.value!)[0]).toBe(21);
    expect(wordsOf(right.value!)[0]).toBe(7);
    expect(wordsOf(material().value!)[0]).toBe(7);
  });

  it("holds two local uniforms in Godot's one material block", () => {
    expect(sharesBuffer(parametersOf('shader_type spatial;\nuniform float a;\nuniform vec3 b;'))).toBe(true);
  });

  it('keeps an instance uniform out of the material block', () => {
    const parameters = parametersOf('shader_type spatial;\nuniform float a;\ninstance uniform float b;');
    expect(parameters.get('b')!.value).toBeUndefined();
  });

  it('holds a global uniform in the material block as its first slot of the global buffer', () => {
    const buffer = new GlobalShaderUniforms(4096);
    buffer.parameters.add('first', 'color', NIL);
    buffer.parameters.add('b', 'vec3', NIL);
    const parameters = bindParameters(
      treeOf('shader_type spatial;\nuniform float a;\nglobal uniform vec3 b;'),
      {
        ...CONTEXT,
        globals: buffer.parameters,
      }
    );

    expect(sharesBuffer(parameters)).toBe(true);
    expect(wordsOf(parameters.get('b')!.value!)[1]).toBe(2);
  });

  it('holds slot 0 for a global the project does not name, and keeps it whatever the material sets', () => {
    const buffer = new GlobalShaderUniforms(4096);
    buffer.parameters.add('first', 'float', NIL);
    buffer.parameters.add('second', 'float', NIL);
    const parameters = bindParameters(
      treeOf('shader_type spatial;\nglobal uniform float missing;\nglobal uniform float second;'),
      {
        ...CONTEXT,
        globals: buffer.parameters,
      }
    );
    parameters.get('second')!.set(textToVariant('7.0'));

    expect([...wordsOf(parameters.get('missing')!.value!).slice(0, 2)]).toEqual([0, 1]);
  });

  it('reads the slot of a global the project adds after the material binds', () => {
    const buffer = new GlobalShaderUniforms(4096);
    buffer.parameters.add('first', 'color', NIL);
    const parameters = bindParameters(treeOf('shader_type spatial;\nglobal uniform float late;'), {
      ...CONTEXT,
      globals: buffer.parameters,
    });
    buffer.parameters.add('late', 'float', NIL);

    expect(wordsOf(parameters.get('late')!.value!)[0]).toBe(2);
  });

  it("samples a global sampler's texture, the override's first, whatever the material sets", () => {
    const buffer = new GlobalShaderUniforms(4096);
    const value = new DataTexture(new Uint8Array(4), 1, 1);
    const override = new DataTexture(new Uint8Array(4), 1, 1);
    buffer.parameters.add('s', 'sampler2D', value);
    const binding = bindParameters(treeOf('shader_type spatial;\nglobal uniform sampler2D s;'), {
      ...CONTEXT,
      globals: buffer.parameters,
    }).get('s')!;
    const sampled = () => ((binding.value as TextureNode).value as DataTexture).image;

    binding.set(new DataTexture(new Uint8Array(4), 1, 1));
    expect(sampled()).toBe(value.image);
    buffer.parameters.setOverride('s', override);
    expect(sampled()).toBe(override.image);
  });

  it('keeps following a global sampler after a dispose, as a material that mounts again reads it', () => {
    const buffer = new GlobalShaderUniforms(4096);
    buffer.parameters.add('s', 'sampler2D', null);
    const binding = bindParameters(treeOf('shader_type spatial;\nglobal uniform sampler2D s;'), {
      ...CONTEXT,
      globals: buffer.parameters,
    }).get('s')!;
    const override = new DataTexture(new Uint8Array(4), 1, 1);

    binding.dispose!();
    buffer.parameters.setOverride('s', override);
    expect(((binding.value as TextureNode).value as DataTexture).image).toBe(override.image);
  });

  it("samples with the shader type's filter and repeat", () => {
    const copy = sampledTexture('shader_type spatial;\nuniform sampler2D s;');
    expect([copy.minFilter, copy.wrapS]).toEqual([LinearMipmapLinearFilter, RepeatWrapping]);
  });

  it("samples a text with no head as the probe harness's canvas_item", () => {
    expect(sampledTexture('uniform sampler2D s;').wrapS).toBe(ClampToEdgeWrapping);
  });

  it('reads white for a Variant on a sampler, which names no texture', () => {
    const binding = parametersOf('uniform sampler2D s : hint_default_black;').get('s')!;
    binding.set(textToVariant('1.5'));
    expect([...((binding.value as TextureNode).value as DataTexture).image.data!.slice(0, 4)]).toEqual([
      255, 255, 255, 255,
    ]);
  });

  it.each([
    ['a texture', new DataTexture()],
    ['a list of textures', [new DataTexture(), null]],
  ])('takes %s on a uniform of a value type as an Object, which Godot reads as zero', (_, value) => {
    expect(() => parametersOf('uniform float u;').get('u')!.set(value)).not.toThrow();
  });

  it.each([
    ['null', null],
    ['NIL', NIL],
  ])('takes %s on a uniform of a value type as an erased value', (_, value) => {
    expect(() => parametersOf('uniform float u;').get('u')!.set(value)).not.toThrow();
  });

  it('can draw with an unset samplerExternalOES array, whose elements read white', () => {
    expect(parametersOf('uniform samplerExternalOES s[2];').get('s')!.isDrawable).toBe(true);
  });

  it('cannot draw while a samplerExternalOES has no texture, where Godot builds no uniform set', () => {
    const external = parametersOf('uniform samplerExternalOES s;').get('s')!;
    const drawable = [external.isDrawable];
    external.set(new DataTexture(new Uint8Array(4), 1, 1));
    expect([...drawable, external.isDrawable]).toEqual([false, true]);
  });

  it('can draw with a sampler2D that has no texture, which reads its default', () => {
    expect(parametersOf('uniform sampler2D s;').get('s')!.isDrawable).toBe(true);
  });

  it('binds a material block of exactly 65536 bytes', () => {
    expect(() => parametersOf('uniform vec4 u[4096];')).not.toThrow();
  });

  it('names the uniform that ends past the 65536 bytes of a WebGL uniform block, at its line', () => {
    expect(() => parametersOf('uniform float f;\nuniform vec4 u[4096];')).toThrow(
      "2:1: Uniform 'u' ends past the 65536 bytes of a WebGL uniform block: the material's uniforms take 65552 bytes."
    );
  });

  it("counts a global uniform's slot index toward the material block, as Godot sizes it", () => {
    expect(() => parametersOf('uniform vec4 u[4096];\nglobal uniform float g;')).toThrow(
      "the material's uniforms take 65552 bytes"
    );
  });
});
