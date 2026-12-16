import { describe, expect, it } from 'vitest';
import type { CallNode, Expression } from '../../language/shaderTree.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { harnessOf, RESULT_BUFFER, stageOf, type CompilerHarness } from './compilerHarness.testkit.js';
import { ExpressionCompiler } from './expressions.js';
import type { Frame } from './frame.js';
import type { Value } from './lanes.js';

/** A harness over `body`, with `result` and the extra `declarations` ahead of `main`. */
const harnessOver = (body: string, declarations = '') =>
  harnessOf(stageOf(`${RESULT_BUFFER}\n${declarations}`, body));

const expressionAt = (harness: CompilerHarness, index: number) => harness.mainStatements[index] as Expression;

const resultWords = (harness: CompilerHarness) => [...new Uint32Array(harness.bytesOf(0))];

describe('ExpressionCompiler', () => {
  it('is built over a program, a scope and the slots of one function', () => {
    const harness = harnessOver('');
    expect(harness.expressions).toBeInstanceOf(ExpressionCompiler);
    expect(harness.expressions.program).toBe(harness.compiled);
    expect(harness.expressions.structOf('NoSuchStruct')).toBeUndefined();
  });

  describe('expression', () => {
    it('adds two locals', () => {
      const harness = harnessOver('uint a = 3u; uint b = 4u; a + b;');
      harness.declareLocal('a', 3);
      harness.declareLocal('b', 4);
      expect(harness.expressions.expression(expressionAt(harness, 2))(harness.frame)).toBe(7);
    });

    it('runs the branch a condition picks and no other', () => {
      const harness = harnessOver('bool pick = false; pick ? result.values[0]++ : result.values[1]++;');
      harness.declareLocal('pick', false);
      harness.expressions.expression(expressionAt(harness, 1))(harness.frame);
      expect(resultWords(harness).slice(0, 2)).toEqual([0, 1]);
    });

    it('skips the right side of && when the left is false', () => {
      const harness = harnessOver('bool no = false; no && result.values[0]++ > 0u;');
      harness.declareLocal('no', false);
      expect(harness.expressions.expression(expressionAt(harness, 1))(harness.frame)).toBe(false);
      expect(resultWords(harness)[0]).toBe(0);
    });

    it('skips the right side of || when the left is true', () => {
      const harness = harnessOver('bool yes = true; yes || result.values[0]++ > 0u;');
      harness.declareLocal('yes', true);
      expect(harness.expressions.expression(expressionAt(harness, 1))(harness.frame)).toBe(true);
      expect(resultWords(harness)[0]).toBe(0);
    });

    it('writes an assignment to its place and gives the value it wrote', () => {
      const harness = harnessOver('uint a = 6u; result.values[2] = a;');
      harness.declareLocal('a', 6);
      expect(harness.expressions.expression(expressionAt(harness, 1))(harness.frame)).toBe(6);
      expect(resultWords(harness)[2]).toBe(6);
    });

    it('reads the target of a compound assignment after the value runs', () => {
      const harness = harnessOver('uint a = 5u; a += 2u;');
      harness.declareLocal('a', 5);
      expect(harness.expressions.expression(expressionAt(harness, 1))(harness.frame)).toBe(7);
      expect(harness.frame.locals[0]).toBe(7);
    });

    it('gives the old value of a post-increment and the new value of a pre-increment', () => {
      const harness = harnessOver('uint a = 5u; a++; ++a;');
      harness.declareLocal('a', 5);
      expect(harness.expressions.expression(expressionAt(harness, 1))(harness.frame)).toBe(5);
      expect(harness.expressions.expression(expressionAt(harness, 2))(harness.frame)).toBe(7);
      expect(harness.frame.locals[0]).toBe(7);
    });

    it('wraps an unsigned decrement below zero', () => {
      const harness = harnessOver('uint a = 0u; a--;');
      harness.declareLocal('a', 0);
      harness.expressions.expression(expressionAt(harness, 1))(harness.frame);
      expect(harness.frame.locals[0]).toBe(0xffffffff);
    });

    it('builds the elements of an array construct', () => {
      const harness = harnessOver('uint a = 3u; uint b = 4u; uint[2](a, b);');
      harness.declareLocal('a', 3);
      harness.declareLocal('b', 4);
      expect(harness.expressions.expression(expressionAt(harness, 2))(harness.frame)).toEqual([3, 4]);
    });

    it('gives the fixed length of an array without reading it', () => {
      const harness = harnessOver('uint items[5]; items.length();');
      expect(harness.expressions.expression(expressionAt(harness, 1))(harness.frame)).toBe(5);
    });

    it('gives the length of a runtime-sized array in a buffer from the bytes bound', () => {
      const harness = harnessOf(
        stageOf(
          'layout(set = 0, binding = 0, std430) buffer Items { uint items[]; } list;',
          'list.items.length();'
        ),
        { bufferBytes: [24] }
      );
      expect(harness.expressions.expression(expressionAt(harness, 0))(harness.frame)).toBe(6);
    });

    it('reads the compute built-ins from the invocation and the run', () => {
      const harness = harnessOver('gl_GlobalInvocationID.x; gl_LocalInvocationIndex; gl_NumWorkGroups.y;');
      const { frame } = harness;
      const frameOfRun: Frame = {
        ...frame,
        invocation: { ...frame.invocation, globalId: [9, 0, 0], localIndex: 4 },
        run: { ...frame.run, groupCount: [1, 3, 1] },
      };
      const [globalId, localIndex, groups] = [0, 1, 2].map((index) =>
        harness.expressions.expression(expressionAt(harness, index))(frameOfRun)
      );
      expect([globalId, localIndex, groups]).toEqual([9, 4, 3]);
    });

    it('refuses a name no declaration gives, naming it', () => {
      const harness = harnessOver('uint a = 1u; a;');
      expect(() => harness.expressions.expression(expressionAt(harness, 1))).toThrow(
        'expected a declaration of a'
      );
    });

    it('refuses a barrier used as an expression', () => {
      const harness = harnessOver('barrier();');
      expect(() => harness.expressions.expression(expressionAt(harness, 0))).toThrow(
        "expected barrier() as a statement in the shader's control flow"
      );
    });

    it('runs a call of a user function and gives what it returns', () => {
      const harness = harnessOver('uint a = 3u; twice(a);', 'uint twice(uint x) { return x * 2u; }');
      harness.declareLocal('a', 3);
      expect(harness.expressions.expression(expressionAt(harness, 1))(harness.frame)).toBe(6);
    });
  });

  describe('owned', () => {
    it('gives a copy of a vector a local holds, so a later write leaves the local', () => {
      const harness = harnessOver('uvec2 v = uvec2(1u, 2u); v;');
      const held: Value = [1, 2];
      harness.declareLocal('v', held);
      const copy = harness.expressions.owned(expressionAt(harness, 1))(harness.frame);
      expect(copy).toEqual([1, 2]);
      expect(copy).not.toBe(held);
    });

    it('gives a lane as it is', () => {
      const harness = harnessOver('uint a = 3u; a;');
      harness.declareLocal('a', 3);
      expect(harness.expressions.owned(expressionAt(harness, 1))(harness.frame)).toBe(3);
    });

    it('gives the held value itself for a plain read', () => {
      const harness = harnessOver('uvec2 v = uvec2(1u, 2u); v;');
      const held: Value = [1, 2];
      harness.declareLocal('v', held);
      expect(harness.expressions.expression(expressionAt(harness, 1))(harness.frame)).toBe(held);
    });
  });

  describe('operands', () => {
    const WRITES_AFTER = 'uvec2 v = uvec2(1u, 2u); v; v.x = 9u;';

    it('copies an operand that a later operand may write, so it keeps its value', () => {
      const harness = harnessOver(WRITES_AFTER);
      harness.declareLocal('v', [1, 2]);
      const [first, second] = harness.expressions.operands([
        expressionAt(harness, 1),
        expressionAt(harness, 2),
      ]);
      const before = first!(harness.frame);
      second!(harness.frame);
      expect(before).toEqual([1, 2]);
    });

    it('leaves an operand as it is when no later operand writes', () => {
      const harness = harnessOver('uvec2 v = uvec2(1u, 2u); v; v;');
      const held: Value = [1, 2];
      harness.declareLocal('v', held);
      const [first] = harness.expressions.operands([expressionAt(harness, 1), expressionAt(harness, 2)]);
      expect(first!(harness.frame)).toBe(held);
    });

    it('gives no evaluation for no operand', () => {
      expect(harnessOver('').expressions.operands([])).toEqual([]);
    });
  });

  describe('mayWrite', () => {
    it('holds an assignment to write and a sum not to', () => {
      const harness = harnessOver('uint a = 1u; a = 2u; a + 1u;');
      expect(harness.expressions.mayWrite(expressionAt(harness, 1))).toBe(true);
      expect(harness.expressions.mayWrite(expressionAt(harness, 2))).toBe(false);
    });
  });

  describe('binding', () => {
    it('gives what a declared name stands for', () => {
      const harness = harnessOver('');
      expect(harness.expressions.binding('result', harness.main.position)).toMatchObject({ kind: 'memory' });
    });

    it('refuses a name no scope declares, at the position it is given', () => {
      const harness = harnessOver('');
      const position = harness.main.position;
      expect(() => harness.expressions.binding('missing', position)).toThrow(
        expect.objectContaining({ name: 'ComputeRefusal', kind: 'unsupported', position })
      );
    });
  });

  describe('place', () => {
    it('gives the place a variable names, which reads and writes the local', () => {
      const harness = harnessOver('uint a = 1u; a;');
      harness.declareLocal('a', 1);
      const place = harness.expressions.place(expressionAt(harness, 1));
      place.write(harness.frame, 8);
      expect(place.read(harness.frame)).toBe(8);
      expect(harness.frame.locals[0]).toBe(8);
    });

    it('refuses an expression that is no place, naming its kind', () => {
      const harness = harnessOver('uint a = 1u; a + 1u;');
      expect(() => harness.expressions.place(expressionAt(harness, 1))).toThrow(ComputeRefusal);
      expect(() => harness.expressions.place(expressionAt(harness, 1))).toThrow(
        'expected a place to write, found operator'
      );
    });
  });

  describe('calls of a user function', () => {
    const OUT_CALL = 'void fill(out uint y) { y = 9u; }\nuint twice(uint x) { return x * 2u; }';

    it('finds the compiled function a call names, and none for a built-in', () => {
      const harness = harnessOver('uint a = 1u; twice(a); min(a, 2u);', OUT_CALL);
      expect(harness.expressions.calleeOf(expressionAt(harness, 1) as CallNode)).toBe(
        harness.compiled.functionNamed('twice')
      );
      expect(harness.expressions.calleeOf(expressionAt(harness, 2) as CallNode)).toBeUndefined();
    });

    it('writes an out argument back into the place the caller passed', () => {
      const harness = harnessOver('uint v = 0u; fill(v);', OUT_CALL);
      harness.declareLocal('v', 0);
      const call = harness.expressions.userCall(expressionAt(harness, 1) as CallNode);
      call(harness.frame);
      expect(harness.frame.locals[0]).toBe(9);
    });

    it('says whether a call has an argument it writes back', () => {
      const harness = harnessOver('uint v = 0u; fill(v); twice(v);', OUT_CALL);
      harness.declareLocal('v', 0);
      expect(harness.expressions.callArguments(expressionAt(harness, 1) as CallNode).hasOutputs).toBe(true);
      expect(harness.expressions.callArguments(expressionAt(harness, 2) as CallNode).hasOutputs).toBe(false);
    });
  });

  describe('inScope', () => {
    it('reads the names of the scope it is given and shares the slots of the function', () => {
      const harness = harnessOver('');
      const inner = harness.expressions.scope.child();
      inner.declare('local', { kind: 'constant', value: 4 });
      const compiler = harness.expressions.inScope(inner);
      expect(compiler.binding('local', harness.main.position)).toEqual({ kind: 'constant', value: 4 });
      expect(compiler.slots).toBe(harness.expressions.slots);
      expect(compiler.program).toBe(harness.compiled);
    });

    it('leaves the compiler it came from reading its own scope', () => {
      const harness = harnessOver('');
      const inner = harness.expressions.scope.child();
      inner.declare('local', { kind: 'constant', value: 4 });
      harness.expressions.inScope(inner);
      expect(() => harness.expressions.binding('local', harness.main.position)).toThrow(ComputeRefusal);
    });
  });
});
