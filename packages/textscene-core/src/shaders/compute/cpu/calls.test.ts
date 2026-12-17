import { describe, expect, it } from 'vitest';
import type { CallNode } from '../../language/shaderTree.js';
import { compileBuiltInCall, isBarrier } from './calls.js';
import { harnessOf, RESULT_BUFFER, stageOf, type CompilerHarness } from './compilerHarness.testkit.js';
import { BoundImage, formatOfName } from './images.js';
import type { Value } from './lanes.js';

const IMAGE_DECLARATIONS = `${RESULT_BUFFER}
layout(set = 0, binding = 1, r32f) uniform image2D img;
layout(set = 0, binding = 2, r32ui) uniform uimage2D counts;
layout(set = 0, binding = 3) uniform sampler2D tex;`;

const imageOf = (
  format: string,
  texels: ArrayLike<number>,
  typed: typeof Float32Array | typeof Uint32Array
) => new BoundImage(typed.from(texels).buffer, formatOfName(format)!, texels.length, 1, 1);

/** A harness whose images are a 2 by 1 `r32f` image, a 2 by 1 `r32ui` image and a texture of the first. */
function harnessWithImages(body: string, declarations = ''): CompilerHarness {
  return harnessOf(stageOf(`${IMAGE_DECLARATIONS}\n${declarations}`, body), {
    images: [
      [],
      [imageOf('DATA_FORMAT_R32_SFLOAT', [1.5, 2.5], Float32Array)],
      [imageOf('DATA_FORMAT_R32_UINT', [10, 20], Uint32Array)],
      [imageOf('DATA_FORMAT_R32_SFLOAT', [1.5, 2.5], Float32Array)],
    ],
  });
}

const harnessOver = (body: string, declarations = '') =>
  harnessOf(stageOf(`${RESULT_BUFFER}\n${declarations}`, body));

/** The value of the call at statement `index` of `main`. */
function callAt(harness: CompilerHarness, index: number, statements = harness.mainStatements): Value {
  return compileBuiltInCall(statements[index] as CallNode, harness.expressions)(harness.frame);
}

const resultWords = (harness: CompilerHarness) => [...new Uint32Array(harness.bytesOf(0))];

describe('isBarrier', () => {
  it('holds the name barrier', () => {
    expect(isBarrier('barrier')).toBe(true);
  });

  it.each(['memoryBarrier', 'groupMemoryBarrier', 'Barrier', ''])('holds %j no barrier', (name) => {
    expect(isBarrier(name)).toBe(false);
  });
});

describe('compileBuiltInCall', () => {
  describe('a built-in function', () => {
    it('runs on the values of its arguments', () => {
      const harness = harnessOver('uint a = 3u; uint b = 2u; min(a, b);');
      harness.declareLocal('a', 3);
      harness.declareLocal('b', 2);
      expect(callAt(harness, 2)).toBe(2);
    });

    it('runs a call of four arguments', () => {
      const harness = harnessOver('bitfieldInsert(0xffffu, 0xau, 4, 4);');
      expect(callAt(harness, 0)).toBe(0xffaf);
    });

    it('evaluates each argument once, in order', () => {
      const harness = harnessOver('uint a = 0u; min(a++, a++);');
      harness.declareLocal('a', 0);
      expect(callAt(harness, 1)).toBe(0);
      expect(harness.frame.locals[0]).toBe(2);
    });
  });

  describe('a memory barrier', () => {
    it.each(['memoryBarrier', 'memoryBarrierShared', 'memoryBarrierBuffer', 'groupMemoryBarrier'])(
      'gives zero for %s and writes nothing',
      (name) => {
        const harness = harnessOver(`${name}();`);
        expect(callAt(harness, 0)).toBe(0);
        expect(resultWords(harness).every((word) => word === 0)).toBe(true);
      }
    );
  });

  describe('an atomic on a buffer', () => {
    const OLD = 6;

    /** Runs `atomic` on a word that holds `OLD`, giving what it returns and what the word holds. */
    function atomicOn(atomic: string): [Value, number] {
      const harness = harnessOver(`${atomic};`);
      new Uint32Array(harness.bytesOf(0))[0] = OLD;
      return [callAt(harness, 0), resultWords(harness)[0]!];
    }

    it.each([
      ['atomicAdd(result.values[0], 3u)', 9],
      ['atomicMin(result.values[0], 3u)', 3],
      ['atomicMax(result.values[0], 9u)', 9],
      ['atomicAnd(result.values[0], 3u)', 2],
      ['atomicOr(result.values[0], 3u)', 7],
      ['atomicXor(result.values[0], 3u)', 5],
      ['atomicExchange(result.values[0], 3u)', 3],
    ])('gives the old value and stores the new one for %s', (atomic, stored) => {
      expect(atomicOn(atomic)).toEqual([OLD, stored]);
    });

    it('stores the swap value when the compare value matches the old one', () => {
      expect(atomicOn('atomicCompSwap(result.values[0], 6u, 9u)')).toEqual([OLD, 9]);
    });

    it('keeps the old value when the compare value differs', () => {
      expect(atomicOn('atomicCompSwap(result.values[0], 5u, 9u)')).toEqual([OLD, OLD]);
    });

    it('wraps an unsigned sum past 32 bits', () => {
      const harness = harnessOver('atomicAdd(result.values[0], 1u);');
      new Uint32Array(harness.bytesOf(0))[0] = 0xffffffff;
      callAt(harness, 0);
      expect(resultWords(harness)[0]).toBe(0);
    });
  });

  describe('a built-in with out arguments', () => {
    it('gives the result and writes each out argument', () => {
      const harness = harnessOver('float whole = 0.0; modf(2.75, whole);');
      harness.declareLocal('whole', 0);
      expect(callAt(harness, 1)).toBe(0.75);
      expect(harness.frame.locals[0]).toBe(2);
    });

    it('stores an out value in the type of its argument', () => {
      const harness = harnessOver('int exponent = 0; frexp(8.0, exponent);');
      harness.declareLocal('exponent', 0);
      expect(callAt(harness, 1)).toBe(0.5);
      expect(harness.frame.locals[0]).toBe(4);
    });

    it('writes an out argument of a call in a buffer', () => {
      const harness = harnessOver('uaddCarry(0xffffffffu, 2u, result.values[3]);');
      expect(callAt(harness, 0)).toBe(1);
      expect(resultWords(harness)[3]).toBe(1);
    });
  });

  describe('an image function', () => {
    it('loads a texel the image holds', () => {
      const harness = harnessWithImages('imageLoad(img, ivec2(1, 0));');
      expect(callAt(harness, 0)).toEqual([2.5, 0, 0, 1]);
    });

    it('stores a texel, which a later load reads', () => {
      const harness = harnessWithImages(
        'imageStore(img, ivec2(0, 0), vec4(7.0)); imageLoad(img, ivec2(0, 0));'
      );
      expect(callAt(harness, 0)).toBe(0);
      expect(callAt(harness, 1)).toEqual([7, 0, 0, 1]);
    });

    it('gives the size of the image', () => {
      const harness = harnessWithImages('imageSize(img);');
      expect(callAt(harness, 0)).toEqual([2, 1]);
    });

    it('loads zeros from a texel past the edge and records the access', () => {
      const harness = harnessWithImages('imageLoad(img, ivec2(2, 0));');
      expect(callAt(harness, 0)).toEqual([0, 0, 0, 0]);
      expect(harness.frame.run.invalidAccesses).toBe(1);
    });

    it('stores nothing to a texel past the edge and records the access', () => {
      const harness = harnessWithImages('imageStore(img, ivec2(-1, 0), vec4(7.0));');
      callAt(harness, 0);
      expect(harness.frame.run.invalidAccesses).toBe(1);
      expect(harness.frame.run.images[1]![0]!.load(0, 0, 0)[0]).toBe(1.5);
    });

    it('gives the old texel from an atomic add and stores the sum', () => {
      const harness = harnessWithImages('imageAtomicAdd(counts, ivec2(1, 0), 5u);');
      expect(callAt(harness, 0)).toBe(20);
      expect(harness.frame.run.images[2]![0]!.load(1, 0, 0)[0]).toBe(25);
    });

    it('gives zero from an atomic past the edge and records the access', () => {
      const harness = harnessWithImages('imageAtomicAdd(counts, ivec2(5, 0), 5u);');
      expect(callAt(harness, 0)).toBe(0);
      expect(harness.frame.run.invalidAccesses).toBe(1);
    });
  });

  describe('a texture function', () => {
    it('fetches the texel at integer coordinates of the first level', () => {
      const harness = harnessWithImages('texelFetch(tex, ivec2(1, 0), 0);');
      expect(callAt(harness, 0)).toEqual([2.5, 0, 0, 1]);
    });

    it('fetches zeros from a level the host does not bind, and records the access', () => {
      const harness = harnessWithImages('texelFetch(tex, ivec2(1, 0), 1);');
      expect(callAt(harness, 0)).toEqual([0, 0, 0, 0]);
      expect(harness.frame.run.invalidAccesses).toBe(1);
    });

    it('gives the size of the first level', () => {
      const harness = harnessWithImages('textureSize(tex, 0);');
      expect(callAt(harness, 0)).toEqual([2, 1]);
    });

    it('samples the nearest texel the coordinate falls in', () => {
      const harness = harnessWithImages('texture(tex, vec2(0.75, 0.5));');
      expect(callAt(harness, 0)).toEqual([2.5, 0, 0, 1]);
    });

    it('gathers a component of the four texels around the coordinate', () => {
      const harness = harnessWithImages('textureGather(tex, vec2(0.5, 0.5), 0);');
      expect(callAt(harness, 0)).toEqual([1.5, 2.5, 2.5, 1.5]);
    });
  });

  describe('a call this port does not run', () => {
    it('refuses a texture function it does not hold, naming it and its argument type', () => {
      const harness = harnessWithImages(
        '',
        'void unused() { textureGrad(tex, vec2(0.5), vec2(0.0), vec2(0.0)); }'
      );
      expect(() => callAt(harness, 0, harness.statementsOf('unused'))).toThrow(
        'expected a texture or image function this port runs, found textureGrad(sampler2D, ...)'
      );
    });
  });
});
