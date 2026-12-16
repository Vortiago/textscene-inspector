import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';
import type { Expression } from '../../language/shaderTree.js';
import { harnessOf, RESULT_BUFFER, stageOf, type CompilerHarness } from './compilerHarness.testkit.js';
import { placeOf, runtimeArrayLength, temporaryRead } from './places.js';

/** Runs `body` in one invocation and returns the four uints it writes to `result.values`. */
function resultsOf(body: string): number[] {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[4]; } result;
layout(set = 0, binding = 1, std430) buffer Vectors { uvec4 v; } vectors;
void main() {
${body}
}
`;
  const { program, refusal } = compileComputeStage({ path: 'places.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [
      { set: 0, binding: 0, buffer: new ArrayBuffer(16) },
      { set: 0, binding: 1, buffer: new Uint32Array([1, 2, 3, 4]).buffer },
    ],
  });
  return [...new Uint32Array((bindings[0] as { buffer: ArrayBuffer }).buffer)];
}

describe('a place inside an indexed owner', () => {
  it("evaluates the owner's index once for a write", () => {
    const values = resultsOf(`
  uvec2 pairs[2] = uvec2[2](uvec2(0u), uvec2(0u));
  int i = 0;
  pairs[i++][1] = 7u;
  result.values[0] = uint(i);
  result.values[1] = pairs[0].y;`);
    expect(values.slice(0, 2)).toEqual([1, 7]);
  });

  it("evaluates the owner's index once for a read", () => {
    const values = resultsOf(`
  uvec2 pairs[2] = uvec2[2](uvec2(3u, 4u), uvec2(5u, 6u));
  int i = 0;
  result.values[0] = pairs[i++][1];
  result.values[1] = uint(i);`);
    expect(values.slice(0, 2)).toEqual([4, 1]);
  });
});

describe('a swizzle of a swizzle of a buffer vector', () => {
  it('reads the lane of the inner swizzle that the outer names', () => {
    const values = resultsOf(`
  result.values[0] = vectors.v.zy.x;
  result.values[1] = vectors.v.wzy.z;`);
    expect(values.slice(0, 2)).toEqual([3, 2]);
  });

  it('writes the lane of the inner swizzle that the outer names', () => {
    const values = resultsOf(`
  vectors.v.zy.x = 9u;
  result.values[0] = vectors.v.z;
  result.values[1] = vectors.v.y;`);
    expect(values.slice(0, 2)).toEqual([9, 2]);
  });
});

const harnessOver = (body: string, declarations = '') =>
  harnessOf(stageOf(`${RESULT_BUFFER}\n${declarations}`, body));

const expressionAt = (harness: CompilerHarness, index: number) => harness.mainStatements[index] as Expression;

describe('placeOf', () => {
  it('reads and writes the element of a local array', () => {
    const harness = harnessOver('uint items[3]; items[1];');
    harness.declareLocal('items', [1, 2, 3]);
    const place = placeOf(expressionAt(harness, 1), harness.expressions)!;
    expect(place.read(harness.frame)).toBe(2);
    place.write(harness.frame, 9);
    expect(harness.frame.locals[0]).toEqual([1, 9, 3]);
  });

  it('reads zero from an index past the end, writes nothing and records each access', () => {
    const harness = harnessOver('uint items[3]; uint at = 5u; items[at];');
    harness.declareLocal('items', [1, 2, 3]);
    harness.declareLocal('at', 5);
    const place = placeOf(expressionAt(harness, 2), harness.expressions)!;
    place.write(harness.frame, 9);
    expect(place.read(harness.frame)).toBe(0);
    expect(harness.frame.locals[0]).toEqual([1, 2, 3]);
    expect(harness.frame.run.invalidAccesses).toBe(2);
  });

  it('treats a negative index as past the end', () => {
    const harness = harnessOver('uint items[3]; int at = -1; items[at];');
    harness.declareLocal('items', [1, 2, 3]);
    harness.declareLocal('at', -1);
    const place = placeOf(expressionAt(harness, 2), harness.expressions)!;
    expect(place.read(harness.frame)).toBe(0);
    expect(harness.frame.run.invalidAccesses).toBe(1);
  });

  it('reads and writes the lanes a swizzle names', () => {
    const harness = harnessOver('uvec3 v = uvec3(1u, 2u, 3u); v.zy;');
    harness.declareLocal('v', [1, 2, 3]);
    const place = placeOf(expressionAt(harness, 1), harness.expressions)!;
    expect(place.read(harness.frame)).toEqual([3, 2]);
    place.write(harness.frame, [8, 9]);
    expect(harness.frame.locals[0]).toEqual([1, 9, 8]);
  });

  it('reads and writes a word of a buffer', () => {
    const harness = harnessOver('result.values[2];');
    const place = placeOf(expressionAt(harness, 0), harness.expressions)!;
    place.write(harness.frame, 7);
    expect(place.read(harness.frame)).toBe(7);
    expect([...new Uint32Array(harness.bytesOf(0))][2]).toBe(7);
  });

  it('writes nothing to a word of a buffer past its end', () => {
    const harness = harnessOver('uint at = 8u; result.values[at];');
    harness.declareLocal('at', 8);
    const place = placeOf(expressionAt(harness, 1), harness.expressions)!;
    place.write(harness.frame, 7);
    expect(place.read(harness.frame)).toBe(0);
    expect([...new Uint32Array(harness.bytesOf(0))].every((word) => word === 0)).toBe(true);
  });

  it('finds the element once when it is bound, so a later change of the index does not move it', () => {
    const harness = harnessOver('uint items[3]; uint at = 0u; items[at];');
    harness.declareLocal('items', [1, 2, 3]);
    harness.declareLocal('at', 0);
    const bound = placeOf(expressionAt(harness, 2), harness.expressions)!.bind(harness.frame);
    harness.frame.locals[1] = 2;
    expect(bound.read()).toBe(1);
  });

  it('gives nothing for an expression that is no place', () => {
    const harness = harnessOver('uint a = 1u; a + 1u;');
    expect(placeOf(expressionAt(harness, 1), harness.expressions)).toBeUndefined();
  });
});

describe('temporaryRead', () => {
  const PAIR = 'struct Pair { uint a; uint b; };\nPair make() { return Pair(1u, 2u); }';

  it('reads one lane of a swizzle of a value no place holds', () => {
    const harness = harnessOver('uvec2 a = uvec2(1u, 2u); uvec2 b = uvec2(3u, 4u); (a + b).y;');
    harness.declareLocal('a', [1, 2]);
    harness.declareLocal('b', [3, 4]);
    expect(temporaryRead(expressionAt(harness, 2), harness.expressions)(harness.frame)).toBe(6);
  });

  it('reads several lanes of a swizzle as a new vector', () => {
    const harness = harnessOver('uvec2 a = uvec2(1u, 2u); uvec2 b = uvec2(3u, 4u); (a + b).yx;');
    harness.declareLocal('a', [1, 2]);
    harness.declareLocal('b', [3, 4]);
    expect(temporaryRead(expressionAt(harness, 2), harness.expressions)(harness.frame)).toEqual([6, 4]);
  });

  it('reads a member of a struct a call returns', () => {
    const harness = harnessOver('make().b;', PAIR);
    expect(temporaryRead(expressionAt(harness, 0), harness.expressions)(harness.frame)).toBe(2);
  });

  it('reads an element of an array a call returns', () => {
    const harness = harnessOver('pick()[1];', 'uint[2] pick() { return uint[2](5u, 6u); }');
    expect(temporaryRead(expressionAt(harness, 0), harness.expressions)(harness.frame)).toBe(6);
  });

  it('refuses an expression that is neither a part of a value nor a place', () => {
    const harness = harnessOver('1u;');
    expect(() => temporaryRead(expressionAt(harness, 0), harness.expressions)).toThrow(
      'expected a readable expression, found constant'
    );
  });
});

describe('runtimeArrayLength', () => {
  const LIST = 'layout(set = 0, binding = 0, std430) buffer List { uint head; uint items[]; } list;';

  it('counts the whole elements after the fixed members that the buffer holds', () => {
    const harness = harnessOf(stageOf(LIST, 'list.items;'), { bufferBytes: [24] });
    const length = runtimeArrayLength(expressionAt(harness, 0), harness.expressions)!;
    expect(length(harness.frame)).toBe(5);
  });

  it('drops a part of an element at the end of the buffer', () => {
    const harness = harnessOf(stageOf(LIST, 'list.items;'), { bufferBytes: [22] });
    const length = runtimeArrayLength(expressionAt(harness, 0), harness.expressions)!;
    expect(length(harness.frame)).toBe(4);
  });

  it('counts none in a buffer that holds the fixed members alone', () => {
    const harness = harnessOf(stageOf(LIST, 'list.items;'), { bufferBytes: [4] });
    const length = runtimeArrayLength(expressionAt(harness, 0), harness.expressions)!;
    expect(length(harness.frame)).toBe(0);
  });

  it('gives nothing for an array a local holds', () => {
    const harness = harnessOver('uint items[3]; items;');
    harness.declareLocal('items', [1, 2, 3]);
    expect(runtimeArrayLength(expressionAt(harness, 1), harness.expressions)).toBeUndefined();
  });

  it('gives nothing for a value in a buffer that is no array', () => {
    const harness = harnessOf(stageOf(LIST, 'list.head;'), { bufferBytes: [24] });
    expect(runtimeArrayLength(expressionAt(harness, 0), harness.expressions)).toBeUndefined();
  });
});
