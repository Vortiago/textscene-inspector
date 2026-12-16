import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';
import type { CallNode, Statement } from '../../language/shaderTree.js';
import { harnessOf, RESULT_BUFFER, stageOf, type CompilerHarness } from './compilerHarness.testkit.js';
import { StepLimitError, type ComputeTraceEntry, type Frame } from './frame.js';
import { FLOW, StatementCompiler, stepsOf, type Part } from './statements.js';

const BARRIER_IN_SWITCH = `#version 450
layout(local_size_x = 2) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[2]; } result;
shared uint lanes[2];
void main() {
  uint lane = gl_LocalInvocationID.x;
  lanes[lane] = lane + 10u;
  switch (1) {
    case 1:
      barrier();
      result.values[lane] = lanes[1u - lane];
      break;
  }
}
`;

describe('a barrier', () => {
  it('waits inside a switch, so each lane reads what the other wrote', () => {
    const { program, refusal } = compileComputeStage({ path: 'switch.glsl', text: BARRIER_IN_SWITCH });
    if (!program) throw new Error(refusal.message);
    const { bindings } = dispatchCompute(program, {
      groups: [1, 1, 1],
      bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(8) }],
    });
    expect([...new Uint32Array(bindings[0]!.buffer!)]).toEqual([11, 10]);
  });
});

/** `count` helpers declared first and defined in call order, so `f0` reaches the barrier through each. */
function barrierChain(count: number): string {
  const names = Array.from({ length: count }, (_, index) => `f${index}`);
  const declared = names.map((name) => `void ${name}();`).join('\n');
  const defined = names
    .map((name, index) => `void ${name}() { ${index + 1 < count ? `f${index + 1}();` : 'barrier();'} }`)
    .join('\n');
  return `#version 450
layout(local_size_x = 2) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[2]; } result;
shared uint lanes[2];
${declared}
${defined}
void main() {
  uint lane = gl_LocalInvocationID.x;
  lanes[lane] = lane + 10u;
  f0();
  result.values[lane] = lanes[1u - lane];
}
`;
}

describe('a barrier reached through called functions', () => {
  it('waits when main reaches it through a chain declared ahead of its bodies', () => {
    const { program, refusal } = compileComputeStage({ path: 'chain.glsl', text: barrierChain(3) });
    if (!program) throw new Error(refusal.message);
    const { bindings } = dispatchCompute(program, {
      groups: [1, 1, 1],
      bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(8) }],
    });
    expect([...new Uint32Array(bindings[0]!.buffer!)]).toEqual([11, 10]);
  });
});

const harnessOver = (body: string) => harnessOf(stageOf(RESULT_BUFFER, body));

const resultWords = (harness: CompilerHarness) => [...new Uint32Array(harness.bytesOf(0))];

/** Compiles every statement of `main` as one block and runs it, giving how it ended. */
function runMain(harness: CompilerHarness) {
  return harness.statements.block(harness.mainStatements).run!(harness.frame);
}

const isBarrierCall = (statement: Statement) =>
  statement.kind === 'operator' &&
  statement.op === 'OP_CALL' &&
  (statement as CallNode).function === 'barrier';

describe('StatementCompiler', () => {
  it('runs the declarations and expressions of a block in order', () => {
    const harness = harnessOver('uint a = 2u; result.values[0] = a + 1u;');
    expect(runMain(harness)).toBe(FLOW.Next);
    expect(resultWords(harness)[0]).toBe(3);
  });

  it('declares each name of a declaration with several declarators', () => {
    const harness = harnessOver('uint a = 1u, b = 2u; result.values[0] = a + b;');
    runMain(harness);
    expect(resultWords(harness)[0]).toBe(3);
  });

  it('gives a declaration with no value the zero of its type', () => {
    const harness = harnessOver('uint a; result.values[0] = a + 5u;');
    runMain(harness);
    expect(resultWords(harness)[0]).toBe(5);
  });

  it('reads the outer name in the initialiser of a declaration that hides it', () => {
    const harness = harnessOver('uint a = 1u; { uint a = a + 1u; result.values[0] = a; }');
    runMain(harness);
    expect(resultWords(harness)[0]).toBe(2);
  });

  it('keeps the names of a block out of the scope around it', () => {
    const harness = harnessOver('{ uint inner = 1u; }');
    runMain(harness);
    expect(harness.expressions.scope.find('inner')).toBeUndefined();
  });

  it('ends a block at a return, leaving the statements after it unrun', () => {
    const harness = harnessOver('result.values[0] = 1u; return; result.values[1] = 2u;');
    expect(runMain(harness)).toBe(FLOW.Return);
    expect(resultWords(harness).slice(0, 2)).toEqual([1, 0]);
  });

  it('runs the then block of an if when the condition holds, and the else block when not', () => {
    const harness = harnessOver(
      'uint a = 1u; if (a == 1u) result.values[0] = 1u; else result.values[0] = 2u; if (a == 2u) result.values[1] = 1u; else result.values[1] = 2u;'
    );
    runMain(harness);
    expect(resultWords(harness).slice(0, 2)).toEqual([1, 2]);
  });

  it('runs nothing for an if with no else when the condition fails', () => {
    const harness = harnessOver('bool no = false; if (no) result.values[0] = 1u;');
    expect(runMain(harness)).toBe(FLOW.Next);
    expect(resultWords(harness)[0]).toBe(0);
  });

  it('counts the passes of a for loop, skipping a pass at continue and leaving at break', () => {
    const harness = harnessOver(`
      for (uint i = 0u; i < 5u; i++) {
        if (i == 1u) continue;
        if (i == 3u) break;
        result.values[0] += 1u;
      }`);
    expect(runMain(harness)).toBe(FLOW.Next);
    expect(resultWords(harness)[0]).toBe(2);
  });

  it('leaves the function at a return inside a loop', () => {
    const harness = harnessOver('for (;;) { result.values[0] = 4u; return; }');
    expect(runMain(harness)).toBe(FLOW.Return);
    expect(resultWords(harness)[0]).toBe(4);
  });

  it('tests a while condition before its first pass and a do condition after it', () => {
    const harness = harnessOver(`
      bool no = false;
      while (no) result.values[0] += 1u;
      do result.values[1] += 1u; while (no);`);
    runMain(harness);
    expect(resultWords(harness).slice(0, 2)).toEqual([0, 1]);
  });

  it('runs a switch from the matching label and falls through until a break', () => {
    const harness = harnessOver(`
      switch (2) {
        case 1: result.values[0] = 1u;
        case 2: result.values[1] = 2u;
        case 3: result.values[2] = 3u; break;
        default: result.values[3] = 4u;
      }`);
    runMain(harness);
    expect(resultWords(harness).slice(0, 4)).toEqual([0, 2, 3, 0]);
  });

  it('runs the default label of a switch that no case matches', () => {
    const harness = harnessOver(`
      switch (9) {
        case 1: result.values[0] = 1u; break;
        default: result.values[3] = 4u;
      }`);
    runMain(harness);
    expect(resultWords(harness).slice(0, 4)).toEqual([0, 0, 0, 4]);
  });

  it('runs nothing for a switch with no match and no default', () => {
    const harness = harnessOver('switch (9) { case 1: result.values[0] = 1u; break; }');
    runMain(harness);
    expect(resultWords(harness)[0]).toBe(0);
  });

  it('stops a loop that runs past the step limit', () => {
    const STEP_LIMIT = 100;
    const harness = harnessOf(stageOf(RESULT_BUFFER, 'while (true) { }'), { stepLimit: STEP_LIMIT });
    expect(() => runMain(harness)).toThrow(StepLimitError);
  });

  it('records each statement with the value it computes when it compiles for a trace', () => {
    const harness = harnessOver('uint a = 1u; a = 2u;');
    const traced = new StatementCompiler(harness.expressions, () => false, true);
    const trace: ComputeTraceEntry[] = [];
    const tracedFrame: Frame = { ...harness.frame, invocation: { ...harness.frame.invocation, trace } };
    traced.block(harness.mainStatements).run!(tracedFrame);
    expect(trace.map((entry) => entry.value)).toEqual([1, 2]);
  });

  it('records no statement when it compiles for no trace', () => {
    const harness = harnessOver('uint a = 1u; a = 2u;');
    const trace: ComputeTraceEntry[] = [];
    const tracedFrame: Frame = { ...harness.frame, invocation: { ...harness.frame.invocation, trace } };
    harness.statements.block(harness.mainStatements).run!(tracedFrame);
    expect(trace).toEqual([]);
  });

  it('refuses a waiting statement that is neither a barrier nor a call of a waiting function', () => {
    const harness = harnessOver('uint a = 1u; a = 2u;');
    const waiting = new StatementCompiler(harness.expressions, () => true, false);
    expect(() => waiting.block(harness.mainStatements.slice(1))).toThrow(
      'expected a barrier only in blocks, branches, loops, switches and calls, found operator'
    );
  });

  describe('a barrier', () => {
    const waiting = (harness: CompilerHarness) =>
      new StatementCompiler(harness.expressions, isBarrierCall, false);

    it('compiles to steps that yield once, and then end with the flow', () => {
      const harness = harnessOver('barrier(); result.values[0] = 1u;');
      const part = waiting(harness).block(harness.mainStatements);
      const steps = part.steps!(harness.frame);
      expect(steps.next().done).toBe(false);
      expect(resultWords(harness)[0]).toBe(0);
      expect(steps.next()).toEqual({ done: true, value: FLOW.Next });
      expect(resultWords(harness)[0]).toBe(1);
    });

    it('makes the block around it steps, and leaves a block with none a plain function', () => {
      const harness = harnessOver('barrier(); { }');
      const part = waiting(harness).block(harness.mainStatements);
      expect(part.steps).toBeDefined();
      expect(part.run).toBeUndefined();
      const plain = harnessOver('{ }');
      expect(plain.statements.block(plain.mainStatements).run).toBeDefined();
    });
  });
});

describe('stepsOf', () => {
  const frame = harnessOver('').frame;

  it('gives the steps a part that waits already has', () => {
    function* waits() {
      yield;
      return FLOW.Break;
    }
    const part: Part = { steps: waits };
    expect(stepsOf(part)).toBe(waits);
  });

  it('runs a part that never waits as steps that end at once with its flow', () => {
    const part: Part = { run: () => FLOW.Continue };
    const steps = stepsOf(part)(frame);
    expect(steps.next()).toEqual({ done: true, value: FLOW.Continue });
  });
});
