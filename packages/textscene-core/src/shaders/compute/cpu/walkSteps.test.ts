import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchGroups } from '../dispatchCompute.js';
import { StepLimitError } from './frame.js';

const STEP_LIMIT = 100_000;

type Bindings = Parameters<typeof dispatchGroups>[1]['bindings'];

function dispatched(
  body: string,
  groups: readonly [number, number, number] = [1, 1, 1],
  bindings: Bindings = []
) {
  const { program, refusal } = compileComputeStage({
    path: 'shader.glsl',
    text: `#version 450\nlayout(local_size_x = 1) in;\n${body}`,
  });
  if (!program) throw new Error(`expected a program, got ${refusal?.message}`);
  return () =>
    dispatchGroups(program, { groups, bindings, stepLimit: STEP_LIMIT }, { first: 0, end: groups[0] });
}

describe('the steps of a copied array', () => {
  it('counts the lanes an assignment of a whole array copies', () => {
    const run = dispatched(`
void main() {
  uint source[20000];
  uint target[20000];
  for (int i = 0; i < 4; i++) target = source;
}`);
    expect(run).toThrow(StepLimitError);
  });

  it('counts the lanes of a declaration that starts an array at zero', () => {
    const run = dispatched(`
void main() {
  for (int i = 0; i < 4; i++) {
    uint values[65536];
  }
}`);
    expect(run).toThrow(StepLimitError);
  });

  it('counts the lanes of each invocation private global array', () => {
    const run = dispatched('uint values[65536];\nvoid main() {}\n', [4, 1, 1]);
    expect(run).toThrow(StepLimitError);
  });

  it('counts the lanes of each workgroup shared array', () => {
    const run = dispatched('shared uint values[65536];\nvoid main() {}\n', [4, 1, 1]);
    expect(run).toThrow(StepLimitError);
  });

  it('leaves a copy of a matrix at the cost of its statement', () => {
    const run = dispatched(`
void main() {
  mat4 source = mat4(1.0);
  mat4 target = source;
  for (int i = 0; i < 1000; i++) target = source;
}`);
    expect(run).not.toThrow();
  });
});

describe('the steps of straight-line statements', () => {
  it('counts each statement a block runs', () => {
    const statements = Array.from({ length: 2000 }, () => '  x = x + 1u;').join('\n');
    const run = dispatched(`void main() {\n  uint x = 0u;\n${statements}\n}`, [100, 1, 1]);
    expect(run).toThrow(StepLimitError);
  });
});

describe('the steps of a buffer read', () => {
  it('counts the lanes a read of a whole buffer array walks', () => {
    const lanes = 20000;
    const run = dispatched(
      `layout(set = 0, binding = 0) buffer Data { uint values[${lanes}]; } data;
void main() {
  for (int i = 0; i < 8; i++) data.values;
}`,
      [1, 1, 1],
      [{ set: 0, binding: 0, buffer: new ArrayBuffer(lanes * 4) }]
    );
    expect(run).toThrow(StepLimitError);
  });

  it('counts the lanes a read of a whole runtime-sized array walks, by its bound buffer', () => {
    const lanes = 20000;
    const run = dispatched(
      `layout(set = 0, binding = 0) buffer Data { uint values[]; } data;
void main() {
  for (int i = 0; i < 8; i++) data.values;
}`,
      [1, 1, 1],
      [{ set: 0, binding: 0, buffer: new ArrayBuffer(lanes * 4) }]
    );
    expect(run).toThrow(StepLimitError);
  });
});

describe('the steps of an out-of-range array read', () => {
  it('counts the lanes of the zero a buffer row out of range reads', () => {
    const lanes = 20000;
    const run = dispatched(
      `layout(set = 0, binding = 0) buffer Data { uint values[2][${lanes}]; } data;
void main() {
  int outside = 5;
  for (int i = 0; i < 8; i++) data.values[outside];
}`,
      [1, 1, 1],
      [{ set: 0, binding: 0, buffer: new ArrayBuffer(2 * lanes * 4) }]
    );
    expect(run).toThrow(StepLimitError);
  });

  it('counts the lanes of the zero a local row out of range reads', () => {
    const run = dispatched(`
void main() {
  uint values[2][20000];
  int outside = 5;
  for (int i = 0; i < 8; i++) values[outside];
}`);
    expect(run).toThrow(StepLimitError);
  });
});

describe('the steps of a constructed array', () => {
  it('counts the lanes of each construction of a wide array', () => {
    const zeros = Array.from({ length: 4096 }, () => '0u').join(', ');
    const run = dispatched(`
void main() {
  for (int i = 0; i < 40; i++) {
    uint values[4096] = uint[4096](${zeros});
  }
}`);
    expect(run).toThrow(StepLimitError);
  });
});

describe('the steps of a compared array', () => {
  it('counts the lanes an equality of two whole arrays walks', () => {
    const run = dispatched(`
void main() {
  uint a[30000];
  uint b[30000];
  bool same = true;
  for (int i = 0; i < 4; i++) same = same && a == b;
}`);
    expect(run).toThrow(StepLimitError);
  });
});

describe('the steps of an expression', () => {
  it('counts each part of a statement, not the statement once', () => {
    const run = dispatched(`
void main() {
  float x = 1.0;
  for (int i = 0; i < 2000; i++) x = x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x;
}`);
    expect(run).toThrow(StepLimitError);
  });

  it('counts each part of a loop condition on each pass', () => {
    const run = dispatched(`
void main() {
  float x = 1.0;
  for (int i = 0; i < 2000 && x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x + x > 0.0; i++) {}
}`);
    expect(run).toThrow(StepLimitError);
  });
});

describe('a read of a whole value larger than an invocation holds', () => {
  const deepChain = (depth: number) =>
    Array.from({ length: depth }, (_, level) =>
      level === 0 ? 'struct S0 { uint value; };' : `struct S${level} { S${level - 1} inner; };`
    ).join('\n');

  it('is refused before it builds the value, however few steps it costs', () => {
    const elements = 20_000;
    const { program } = compileComputeStage({
      path: 'shader.glsl',
      text: `#version 450\nlayout(local_size_x = 1) in;\n${deepChain(200)}
layout(set = 0, binding = 0) buffer Data { S199 values[]; } data;
void main() { data.values; }`,
    });
    const bindings = [{ set: 0, binding: 0, buffer: new ArrayBuffer(elements * 4) }];
    const run = () =>
      dispatchGroups(program!, { groups: [1, 1, 1], bindings, stepLimit: 2 ** 32 }, { first: 0, end: 1 });
    expect(run).toThrow(/the read builds a value of \d+ lanes, more than the 1048576 an invocation holds/);
  });
});
