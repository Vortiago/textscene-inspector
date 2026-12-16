import { describe, expect, it } from 'vitest';
import { compileComputeStage } from './compileCompute.js';
import { dispatchCompute } from './dispatchCompute.js';
import { webgl2Plan } from './webgl2/webgl2Plan.js';

/** The larger program of each pair has this many times the parts of the smaller. */
const GROWTH = 4;

/** Linear work grows by `GROWTH` and quadratic by its square: this bound sits between, past timer noise. */
const TIME_RATIO_AT_MOST = 2 * GROWTH;

/** Runs of each size; the fastest is kept, so a pause of the test process counts once at most. */
const RUNS = 3;

/** An image-only program, which the WebGL2 planner plans in full or within its compile work. */
const HEADER = `#version 450
layout(local_size_x = 8, local_size_y = 8) in;
layout(set = 0, binding = 0, rgba32f) uniform restrict writeonly image2D first;
`;

const STORE = '  imageStore(first, ivec2(gl_GlobalInvocationID.xy), vec4(v));\n';

/** A program shape whose parts a user can repeat, and the parts of its smaller program. */
interface Shape {
  /** Few enough that the larger program plans within the compile work when the work is linear. */
  readonly parts: number;
  readonly build: (n: number) => string;
}

/** Each barrier ends a WebGL2 pass, and each pass sets up the shared arrays again. */
const BARRIERS = 50;
const PARTS = 400;

const SHAPES: Record<string, Shape> = {
  'stores at a local address': {
    parts: PARTS,
    build: (n) =>
      `void main() {\n  ivec2 p = ivec2(gl_GlobalInvocationID.xy);\n${'  imageStore(first, p, vec4(1.0));\n'.repeat(n)}}`,
  },
  'shared writes between barriers': {
    parts: BARRIERS,
    build: (n) =>
      `shared float s[64];\nvoid main() {\n${Array.from({ length: n }, (_, i) => `  s[${i % 64}] = ${i}.0;\n  barrier();\n`).join('')}  float v = s[gl_LocalInvocationIndex];\n${STORE}}`,
  },
  'helper calls': {
    parts: PARTS,
    build: (n) =>
      `${Array.from({ length: n }, (_, i) => `float h${i}(float v) { return v + ${i}.0; }\n`).join('')}void main() {\n  float v = 0.0;\n${Array.from({ length: n }, (_, i) => `  v = h${i}(v);\n`).join('')}${STORE}}`,
  },
  declarators: {
    parts: PARTS,
    build: (n) =>
      `void main() {\n${Array.from({ length: n }, (_, i) => `  float a${i} = ${i}.0;\n`).join('')}  float v = a0;\n${STORE}}`,
  },
  'reads of one local': {
    parts: PARTS,
    build: (n) => `void main() {\n  float v = 1.0;\n${'  v = v * 0.5 + v;\n'.repeat(n)}${STORE}}`,
  },
};

/** Compiles, plans for WebGL2 and dispatches one workgroup of `text`; returns why WebGL2 refuses it. */
function handle(text: string): string | undefined {
  const { program, refusal } = compileComputeStage({ path: 'growth.glsl', text });
  if (!program) throw new Error(`expected a program, got ${refusal.message}`);
  const plan = webgl2Plan(program);
  const image = {
    width: 8,
    height: 8,
    format: 'DATA_FORMAT_R32G32B32A32_SFLOAT',
    bytes: new ArrayBuffer(8 * 8 * 16),
  };
  dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [{ set: 0, binding: 0, image }],
  });
  return 'reason' in plan ? plan.reason : undefined;
}

function fastestMs(text: string, run: (text: string) => unknown = handle): number {
  let fastest = Number.POSITIVE_INFINITY;
  for (let attempt = 0; attempt < RUNS; attempt++) {
    const start = performance.now();
    run(text);
    fastest = Math.min(fastest, performance.now() - start);
  }
  return fastest;
}

/** A struct of `depth` levels, each two members of the level below, in a buffer; `use` reads or holds it. */
function nestedStructs(depth: number, use = 'void main() { data.v = 1.0; }'): string {
  const levels = Array.from({ length: depth }, (_, n) => `struct S${n + 1} { S${n} a; S${n} b; };\n`);
  return `#version 450
layout(local_size_x = 1) in;
struct S0 { float x; };
${levels.join('')}layout(set = 0, binding = 0, std430) buffer Data { S${depth} nested; float v; } data;
${use.replaceAll('S#', `S${depth}`)}
`;
}

/** Each walk over a struct's members: one that visits a nested struct once a level, not 2^depth times. */
const TYPE_WALKS: Record<string, { readonly levels: number; readonly use: string }> = {
  'its buffer layout': { levels: 4, use: 'void main() { data.v = 1.0; }' },
  'a whole read of its buffer value': { levels: 4, use: 'void main() { data.nested; }' },
  'a whole write of its buffer value': { levels: 4, use: 'void main() { data.nested = data.nested; }' },
  'the lanes of a local past the budget': { levels: 24, use: 'void main() { S# local; }' },
  'the zero of a shared value past the budget': { levels: 24, use: 'shared S# held;\nvoid main() {}' },
  'the copy of a parameter past the budget': {
    levels: 24,
    use: 'void f(S# p) {}\nvoid main() { f(data.nested); }',
  },
};

const compile = (text: string) => compileComputeStage({ path: 'growth.glsl', text });

/** A program that reads a whole buffer array of `length` elements. */
const wholeBufferRead = (length: number) => `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Data { uint values[${length}]; } data;
void main() { data.values; }
`;

/** A buffer array this long takes no compile time of its own when nothing builds its values. */
const LONG_BUFFER = 4_000_000;
const SHORT_BUFFER = 1_000;

describe('the work a program takes as it grows', () => {
  it.each(Object.entries(SHAPES))('takes time about linear in its %s', (_, { parts, build }) => {
    const small = fastestMs(`${HEADER}${build(parts)}`);
    const large = fastestMs(`${HEADER}${build(parts * GROWTH)}`);
    expect(large / small).toBeLessThan(TIME_RATIO_AT_MOST);
  });

  it.each(Object.entries(SHAPES))(
    'plans for WebGL2 within its compile work at either size of its %s',
    (_, { parts, build }) => {
      expect(handle(`${HEADER}${build(parts)}`)).toBeUndefined();
      expect(handle(`${HEADER}${build(parts * GROWTH)}`)).toBeUndefined();
    }
  );

  it.each(Object.entries(TYPE_WALKS))(
    'takes compile time about linear in the levels of a struct of two of the level below, for %s',
    (_, { levels, use }) => {
      const small = fastestMs(nestedStructs(levels, use), compile);
      const large = fastestMs(nestedStructs(levels * GROWTH, use), compile);
      expect(large / small).toBeLessThan(TIME_RATIO_AT_MOST);
    }
  );

  it('takes compile time independent of the length of a buffer array it reads whole', () => {
    const short = fastestMs(wholeBufferRead(SHORT_BUFFER), compile);
    const long = fastestMs(wholeBufferRead(LONG_BUFFER), compile);
    expect(long / short).toBeLessThan(TIME_RATIO_AT_MOST);
  });
});
