import { describe, expect, it } from 'vitest';
import { builtInOverloads, namedRow, resolvedOverload } from './glslRows.js';
import { canonicalType } from './glslTypes.js';

describe('builtInOverloads', () => {
  it('expands the table once per built-in, including half precision', () => {
    const rows = builtInOverloads('sin');
    expect(builtInOverloads('sin')).toBe(rows);
    expect(rows.filter((row) => row.id === 'sin(vec2)')).toHaveLength(1);
    expect(resolvedOverload(rows, ['f16vec2'])?.returns).toBe('f16vec2');
  });

  it('does not extend opaque texture signatures to half precision', () => {
    const rows = builtInOverloads('texture');
    expect(rows.some((row) => row.id === 'texture(sampler2D,vec2)')).toBe(true);
    expect(rows.some((row) => row.id === 'texture(sampler2D,f16vec2)')).toBe(false);
  });

  it('gives the 16-bit integer forms of the functions glslang adds', () => {
    expect(resolvedOverload(builtInOverloads('abs'), ['i16vec2'])?.returns).toBe('i16vec2');
    expect(resolvedOverload(builtInOverloads('max'), ['u16vec3', 'uint16_t'])?.returns).toBe('u16vec3');
    expect(resolvedOverload(builtInOverloads('halfBitsToUint16'), ['f16vec4'])?.returns).toBe('u16vec4');
    expect(resolvedOverload(builtInOverloads('lessThan'), ['i16vec2', 'i16vec2'])?.returns).toBe('bvec2');
  });

  it('gives the multisample texture reads of GLSL 4.50, section 8.9.1, over each texel type', () => {
    expect(resolvedOverload(builtInOverloads('textureSamples'), ['usampler2DMS'])?.returns).toBe('int');
    expect(resolvedOverload(builtInOverloads('textureSamples'), ['texture2DMS'])?.returns).toBe('int');
    expect(resolvedOverload(builtInOverloads('texelFetch'), ['isampler2DMS', 'ivec2', 'int'])?.returns).toBe(
      'ivec4'
    );
    expect(resolvedOverload(builtInOverloads('texelFetch'), ['texture2DMS', 'ivec2', 'int'])?.returns).toBe(
      'vec4'
    );
    expect(resolvedOverload(builtInOverloads('textureSize'), ['utexture2DMS'])?.returns).toBe('ivec2');
  });

  it('gives the multisample array reads, over each texel type', () => {
    const fetch = builtInOverloads('texelFetch');
    expect(resolvedOverload(fetch, ['usampler2DMSArray', 'ivec3', 'int'])?.returns).toBe('uvec4');
    expect(resolvedOverload(fetch, ['texture2DMSArray', 'ivec3', 'int'])?.returns).toBe('vec4');
    expect(resolvedOverload(builtInOverloads('textureSize'), ['isampler2DMSArray'])?.returns).toBe('ivec3');
    expect(resolvedOverload(builtInOverloads('textureSize'), ['texture2DMSArray'])?.returns).toBe('ivec3');
    expect(resolvedOverload(builtInOverloads('textureSamples'), ['sampler2DMSArray'])?.returns).toBe('int');
    expect(resolvedOverload(builtInOverloads('textureSamples'), ['utexture2DMSArray'])?.returns).toBe('int');
  });

  it('leaves out halfBitsToInt16 on three lanes, which glslang misspells', () => {
    const rows = builtInOverloads('halfBitsToInt16');
    expect(rows.map((row) => row.args?.[0])).toEqual(['float16_t', 'f16vec2', 'f16vec4']);
  });

  it('retains matrix conversions that Godot classifies as functions', () => {
    expect(resolvedOverload(builtInOverloads('mat3'), ['mat2'])).toBe(namedRow('mat3(mat2)'));
  });

  it('leaves user identifiers and inherited property names out of the function table', () => {
    for (const name of ['user_lighting', 'toString', '__proto__']) expect(builtInOverloads(name)).toEqual([]);
  });
});

describe('resolvedOverload', () => {
  const float = namedRow('min(float,float)');
  const uint = namedRow('min(uint,uint)');
  const int = namedRow('min(int,int)');

  it('chooses an exact signature after earlier implicit matches', () => {
    expect(resolvedOverload([float, uint, int], ['int', 'int'])).toBe(int);
    expect(resolvedOverload([float, uint], ['int', 'uint'])).toBe(uint);
  });

  it('keeps table order when both candidates need the same number of conversions', () => {
    expect(resolvedOverload([float, uint], ['int', 'int'])).toBe(float);
    expect(resolvedOverload([uint, float], ['int', 'int'])).toBe(uint);
  });

  it('accepts the square matrix aliases without a conversion', () => {
    const rows = builtInOverloads('transpose');
    expect(resolvedOverload(rows, ['mat4x4'])?.returns).toBe('mat4');
    expect(resolvedOverload(rows, ['f16mat4x4'])?.returns).toBe('f16mat4');
    expect(canonicalType('mat2x3')).toBe('mat2x3');
    expect(canonicalType('UserStruct')).toBe('UserStruct');
  });

  it('rejects a mismatched arity, vector width or scalar kind', () => {
    const rows = builtInOverloads('min');
    expect(resolvedOverload(rows, ['int'])).toBeUndefined();
    expect(resolvedOverload(rows, ['ivec3', 'vec4'])).toBeUndefined();
    expect(resolvedOverload(rows, ['int', 'bool'])).toBeUndefined();
  });
});
