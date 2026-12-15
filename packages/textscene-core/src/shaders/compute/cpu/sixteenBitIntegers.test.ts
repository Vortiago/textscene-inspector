import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

/** Runs `body` in one invocation and returns the eight uints it writes to `result.values`. */
function wordsOf(body: string): number[] {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[8]; } result;
${body}
`;
  const { program, refusal } = compileComputeStage({ path: 'sixteenBit.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(32) }],
  });
  return [...new Uint32Array((bindings[0] as { buffer: ArrayBuffer }).buffer)];
}

const first = (body: string) => wordsOf(`void main() { ${body} }`)[0];

describe('uint16_t', () => {
  it('wraps a constructed value to 16 bits', () => {
    expect(first('result.values[0] = uint(uint16_t(70000u));')).toBe(4464);
  });

  it('wraps an addition and a subtraction to 16 bits', () => {
    expect(first('uint16_t a = uint16_t(65535u); a += uint16_t(2u); result.values[0] = uint(a);')).toBe(1);
    expect(first('uint16_t a = uint16_t(1u); a -= uint16_t(2u); result.values[0] = uint(a);')).toBe(65535);
  });

  it('wraps a multiplication and a left shift to 16 bits', () => {
    expect(first('uint16_t a = uint16_t(300u); result.values[0] = uint(a * a);')).toBe(24464);
    expect(first('uint16_t a = uint16_t(0x8001u); result.values[0] = uint(a << 1);')).toBe(2);
  });

  it('shifts right without a sign', () => {
    expect(first('uint16_t a = uint16_t(0x8000u); result.values[0] = uint(a >> 15);')).toBe(1);
  });
});

describe('int16_t', () => {
  it('wraps a constructed value to a signed 16-bit value', () => {
    expect(first('result.values[0] = uint(int(int16_t(40000)));')).toBe(0xffff9c40);
  });

  it('wraps an overflow to the negative range', () => {
    expect(first('int16_t a = int16_t(32767); a += int16_t(1); result.values[0] = uint(int(a));')).toBe(
      0xffff8000
    );
  });

  it('shifts right with the sign', () => {
    expect(first('int16_t a = int16_t(-32768); result.values[0] = uint(int(a >> int16_t(15)));')).toBe(
      0xffffffff
    );
  });

  it('keeps the most negative value under abs, as two-complement does', () => {
    expect(first('result.values[0] = uint(int(abs(int16_t(-32768))));')).toBe(0xffff8000);
  });

  it('converts a uint16_t to its signed reading and back', () => {
    expect(first('result.values[0] = uint(uint16_t(int16_t(uint16_t(65535u))));')).toBe(65535);
    expect(first('result.values[0] = uint(int(int16_t(uint16_t(65535u))));')).toBe(0xffffffff);
  });
});

describe('16-bit vectors', () => {
  it('builds an i16vec2 from a uvec2 by wrapping each lane', () => {
    const [x, y] = wordsOf(`void main() {
  i16vec2 p = i16vec2(uvec2(65535u, 3u)) + i16vec2(1, -1);
  ivec2 q = ivec2(p);
  result.values[0] = uint(q.x);
  result.values[1] = uint(q.y);
}`);
    expect([x, y]).toEqual([0, 2]);
  });

  it('broadcasts a scalar into a u16vec4', () => {
    const words = wordsOf(`void main() {
  uvec4 v = uvec4(u16vec4(uint16_t(7u)));
  result.values[0] = v.x + v.y + v.z + v.w;
}`);
    expect(words[0]).toBe(28);
  });

  it('applies abs, min, max and clamp per lane', () => {
    const words = wordsOf(`void main() {
  i16vec2 a = i16vec2(-3, 9);
  ivec2 absolute = ivec2(abs(a));
  ivec2 smallest = ivec2(min(a, i16vec2(0, 20)));
  ivec2 largest = ivec2(max(a, int16_t(1)));
  ivec2 clamped = ivec2(clamp(a, int16_t(-1), int16_t(5)));
  result.values[0] = uint(absolute.x + absolute.y * 100);
  result.values[1] = uint(smallest.x + smallest.y * 100);
  result.values[2] = uint(largest.x + largest.y * 100);
  result.values[3] = uint(clamped.x + clamped.y * 100);
}`);
    expect(words.slice(0, 4)).toEqual([903, 897, 901, 499]);
  });
});

describe('16-bit conversions', () => {
  it('reads a half float as its bits and back', () => {
    expect(first('result.values[0] = uint(halfBitsToUint16(float16_t(1.0)));')).toBe(0x3c00);
    expect(first('result.values[0] = uint(float(uint16BitsToHalf(uint16_t(0x4000u))));')).toBe(2);
  });

  it('promotes a 16-bit integer to int implicitly in arithmetic', () => {
    expect(first('int16_t a = int16_t(-2); int sum = a + 70000; result.values[0] = uint(sum);')).toBe(69998);
  });

  it('packs and unpacks two 16-bit lanes in a uint', () => {
    const words = wordsOf(`void main() {
  uint packed = packUint2x16(u16vec2(1u, 2u));
  u16vec2 lanes = unpackUint2x16(packed);
  result.values[0] = packed;
  result.values[1] = uint(lanes.y);
}`);
    expect(words.slice(0, 2)).toEqual([0x20001, 2]);
  });
});

describe('16-bit bit functions', () => {
  it('counts the bits of a negative int16_t within its 16 bits', () => {
    expect(first('result.values[0] = uint(int(bitCount(int16_t(-1))));')).toBe(16);
  });

  it('extracts a signed field with its sign', () => {
    expect(
      first('result.values[0] = uint(int(bitfieldExtract(int16_t(0x00f0), int16_t(4), int16_t(4))));')
    ).toBe(0xffffffff);
  });

  it('unpacks signed lanes with their sign and packs them back', () => {
    const words = wordsOf(`void main() {
  i16vec2 lanes = unpackInt2x16(0xffff0001);
  result.values[0] = uint(int(lanes.x));
  result.values[1] = uint(int(lanes.y));
  result.values[2] = uint(packInt2x16(lanes));
}`);
    expect(words.slice(0, 3)).toEqual([1, 0xffffffff, 0xffff0001]);
  });

  it('compares and selects per lane', () => {
    const words = wordsOf(`void main() {
  bvec2 less = lessThan(u16vec2(1u, 9u), u16vec2(2u, 3u));
  uvec2 picked = uvec2(mix(u16vec2(10u, 20u), u16vec2(30u, 40u), less));
  result.values[0] = picked.x;
  result.values[1] = picked.y;
}`);
    expect(words.slice(0, 2)).toEqual([30, 20]);
  });
});

describe('an out argument of another type', () => {
  it('stores a negative frexp exponent in a uint as its bits', () => {
    expect(first('uint e; frexp(0.25, e); result.values[0] = e / 2u;')).toBe(0x7fffffff);
  });

  it('stores a negative frexp exponent in a uint16_t within its 16 bits', () => {
    expect(first('uint16_t e; frexp(float16_t(0.25), e); result.values[0] = uint(e);')).toBe(0xffff);
  });
});
