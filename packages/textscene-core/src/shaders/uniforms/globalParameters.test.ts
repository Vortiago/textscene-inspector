import { describe, expect, it, vi } from 'vitest';
import { Texture } from 'three';
import { NIL, variant } from '../../godot/variant/value/variant.js';
import { structOf } from '../../godot/variant/value/mathLayout.js';
import { GlobalShaderUniforms } from './globalShaderUniforms.js';

const FLOAT_BITS = new Float32Array(1);
const UINT_BITS = new Uint32Array(FLOAT_BITS.buffer);
const bitsOf = (lane: number) => ((FLOAT_BITS[0] = lane), UINT_BITS[0]!);
const floatsAt = (buffer: GlobalShaderUniforms, slot: number, slots = 1) =>
  [...buffer.words.subarray(slot * 4, (slot + slots) * 4)].map(
    (bits) => ((UINT_BITS[0] = bits), FLOAT_BITS[0]!)
  );
const wordsAt = (buffer: GlobalShaderUniforms, slot: number) => [
  ...buffer.words.subarray(slot * 4, slot * 4 + 4),
];

const RED = variant('COLOR', { r: 1, g: 0, b: 0, a: 1 });
const GREY = variant('COLOR', { r: 0.5, g: 0.5, b: 0.5, a: 1 });

describe('GlobalParameters', () => {
  it('compares the words the shader reads for both base values and overrides', () => {
    const buffer = new GlobalShaderUniforms();
    const renderer = {};
    const { parameters } = buffer;
    parameters.add('gain', 'float', variant('FLOAT', 1));
    const before = buffer.uploaded(renderer).version;
    const revision = parameters.versionOf('gain');
    parameters.set('gain', variant('FLOAT', 1 + Number.EPSILON));
    parameters.setOverride('gain', variant('FLOAT', 1));
    parameters.set('gain', variant('FLOAT', 2));
    expect(buffer.uploaded(renderer).version).toBe(before);
    expect(parameters.versionOf('gain')).toBe(revision);
    parameters.setOverride('gain', NIL);
    expect(parameters.versionOf('gain')).toBeGreaterThan(revision);
    expect(buffer.uploaded(renderer).version).toBe(before + 1);
    expect(floatsAt(buffer, 0)[0]).toBe(2);
  });

  it('gives each global the first free slots in the order it is added', () => {
    const { parameters } = new GlobalShaderUniforms(4096);
    parameters.add('a', 'float', variant('FLOAT', 0.25));
    parameters.add('b', 'color', RED);
    parameters.add('c', 'mat4', NIL);
    parameters.add('d', 'int', variant('INT', 3n));

    expect(['a', 'b', 'c', 'd'].map((name) => parameters.indexOf(name))).toEqual([0, 1, 3, 7]);
  });

  it('adds no global past the end of a full buffer, so its readers read slot 0', () => {
    const { parameters } = new GlobalShaderUniforms(1);
    parameters.add('a', 'float', variant('FLOAT', 0.25));
    parameters.add('b', 'color', RED);

    expect(parameters.indexOf('b')).toBe(0);
  });

  it('frees the slots of a removed global for the next one', () => {
    const { parameters } = new GlobalShaderUniforms(4096);
    parameters.add('a', 'color', RED);
    parameters.add('b', 'float', variant('FLOAT', 0.25));
    parameters.remove('a');
    parameters.add('c', 'vec4', NIL);

    expect([parameters.indexOf('a'), parameters.indexOf('c')]).toEqual([0, 0]);
  });

  it('tells the readers of a removed texture global that it binds none', () => {
    const { parameters } = new GlobalShaderUniforms(4096);
    parameters.add('noise', 'sampler2D', new Texture());
    const changed = vi.fn();
    parameters.onChange('noise', changed);
    parameters.remove('noise');

    expect([changed.mock.calls.length, parameters.textureOf('noise')]).toEqual([1, null]);
  });

  it('tells the readers of a name that it now has slots, as a material rereads its index', () => {
    const { parameters } = new GlobalShaderUniforms(4096);
    parameters.add('a', 'float', variant('FLOAT', 0.25));
    const changed = vi.fn();
    parameters.onChange('b', changed);
    parameters.add('b', 'float', variant('FLOAT', 0.5));

    expect([changed.mock.calls.length, parameters.indexOf('b')]).toEqual([1, 1]);
  });

  it('points a name the project lacks at slot 0, which Godot writes for it', () => {
    const { parameters } = new GlobalShaderUniforms(4096);
    parameters.add('a', 'float', variant('FLOAT', 0.25));

    expect(parameters.indexOf('missing')).toBe(0);
  });

  it('stores a colour as written, then as linear in the next slot', () => {
    const buffer = new GlobalShaderUniforms(4096);
    buffer.parameters.add('grey', 'color', GREY);

    expect(floatsAt(buffer, 0, 2)).toEqual([
      0.5,
      0.5,
      0.5,
      1,
      ...[0.21404114, 0.21404114, 0.21404114].map(Math.fround),
      1,
    ]);
  });

  it('stores a bool as the float 1, and an int as its own bits', () => {
    const buffer = new GlobalShaderUniforms(4096);
    buffer.parameters.add('flag', 'bool', variant('BOOL', true));
    buffer.parameters.add('count', 'int', variant('INT', -2n));

    expect(wordsAt(buffer, 0)).toEqual([bitsOf(1), 0, 0, 0]);
    expect(wordsAt(buffer, 1)).toEqual([0xfffffffe, 0, 0, 0]);
  });

  it('stores a bvec as one float per bit of its int', () => {
    const buffer = new GlobalShaderUniforms(4096);
    buffer.parameters.add('mask', 'bvec3', variant('INT', 5n));

    expect(floatsAt(buffer, 0)).toEqual([1, 0, 1, 0]);
  });

  it('stores a Transform2D as three padded columns, the origin with a 1', () => {
    const buffer = new GlobalShaderUniforms(4096);
    buffer.parameters.add('t', 'transform_2d', structOf('TRANSFORM2D', [1, 2, 3, 4, 5, 6]));

    expect(floatsAt(buffer, 0, 3)).toEqual([1, 2, 0, 0, 3, 4, 0, 0, 5, 6, 1, 0]);
  });

  it("stores a Transform3D's basis rows as padded columns, then the origin with a 1", () => {
    const buffer = new GlobalShaderUniforms(4096);
    buffer.parameters.add('t', 'transform', structOf('TRANSFORM3D', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]));

    expect(floatsAt(buffer, 0, 4)).toEqual([1, 4, 7, 0, 2, 5, 8, 0, 3, 6, 9, 0, 10, 11, 12, 1]);
  });

  it('stores a mat2 from a float array, which a shorter array fills with zeros', () => {
    const buffer = new GlobalShaderUniforms(4096);
    buffer.parameters.add('m', 'mat2', variant('PACKED_FLOAT32_ARRAY', [1, 2, 3]));

    expect(floatsAt(buffer, 0, 2)).toEqual([1, 2, 0, 0, 3, 0, 0, 0]);
  });

  it("stores an override over the project's value, and the value again once the override is cleared", () => {
    const buffer = new GlobalShaderUniforms(4096);
    buffer.parameters.add('amount', 'float', variant('FLOAT', 0.25));

    buffer.parameters.setOverride('amount', variant('FLOAT', 0.75));
    expect(floatsAt(buffer, 0)[0]).toBe(0.75);
    buffer.parameters.setOverride('amount', NIL);
    expect(floatsAt(buffer, 0)[0]).toBe(0.25);
  });

  it('keeps the override in the buffer when the value changes under it', () => {
    const buffer = new GlobalShaderUniforms(4096);
    buffer.parameters.add('amount', 'float', variant('FLOAT', 0.25));
    buffer.parameters.setOverride('amount', variant('FLOAT', 0.75));

    buffer.parameters.set('amount', variant('FLOAT', 0.5));

    expect(floatsAt(buffer, 0)[0]).toBe(0.75);
  });

  it('ignores an override of a name the project lacks', () => {
    const buffer = new GlobalShaderUniforms(4096);
    buffer.parameters.add('amount', 'float', variant('FLOAT', 0.25));

    buffer.parameters.setOverride('missing', variant('FLOAT', 0.75));

    expect(floatsAt(buffer, 0)[0]).toBe(0.25);
  });

  it('gives a texture global no slot, and its override before its value', () => {
    const { parameters } = new GlobalShaderUniforms(4096);
    const value = new Texture();
    const override = new Texture();
    parameters.add('tex', 'sampler2D', value);
    parameters.add('amount', 'float', variant('FLOAT', 0.25));

    expect(parameters.indexOf('amount')).toBe(0);
    expect(parameters.textureOf('tex')).toBe(value);
    parameters.setOverride('tex', override);
    expect(parameters.textureOf('tex')).toBe(override);
  });

  it('tells a reader of a texture global each time its texture changes', () => {
    const { parameters } = new GlobalShaderUniforms(4096);
    parameters.add('tex', 'sampler2D', null);
    const changed = vi.fn();
    parameters.onChange('tex', changed);

    parameters.set('tex', new Texture());
    parameters.setOverride('tex', new Texture());

    expect(changed).toHaveBeenCalledTimes(2);
  });
});
