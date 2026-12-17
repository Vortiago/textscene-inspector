import { describe, expect, it } from 'vitest';
import { ComputeDispatchError } from '../checkDispatch.js';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';
import type { StructNode } from '../../language/shaderTree.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { LaneBudget, runtimeWalkStepsOf, walkStepsOf } from './valueBudget.js';
import type { StructOf } from './values.js';

const stageOf = (declarations: string, body: string, size = 1) => `#version 450
layout(local_size_x = ${size}) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
${declarations}
void main() {
${body}
}
`;

const compiled = (text: string) => compileComputeStage({ path: 'budget.glsl', text });

const refusalOf = (text: string) => {
  const { refusal } = compiled(text);
  if (!refusal) throw new Error('expected a refusal, found a program');
  return refusal;
};

describe('the private values of one invocation', () => {
  it('refuse a global array past the budget, before any is allocated', () => {
    const refusal = refusalOf(stageOf('uvec4 scratch[20000000];', ''));
    expect(refusal.kind).toBe('unsupported');
    expect(refusal.message).toContain('scratch');
    expect(refusal.message).toContain('expected at most 1048576 lanes, found 80000000');
  });

  it('refuse a local array past the budget', () => {
    const refusal = refusalOf(stageOf('', 'uint scratch[2000000]; result.values[0] = scratch[1];'));
    expect(refusal.message).toContain('scratch');
    expect(refusal.message).toContain('expected at most 1048576 lanes, found 2000000');
  });

  it('count the globals with the locals of a function', () => {
    const refusal = refusalOf(
      stageOf('uint held[600000];', 'uint more[600000]; result.values[0] = more[0];')
    );
    expect(refusal.message).toContain('more');
    expect(refusal.message).toContain('found 1200000');
  });

  it('count the locals of every compiled function together, as each keeps its zero values', () => {
    const callees = Array.from(
      { length: 8 },
      (_, index) => `uint f${index}() { uint a[600000]; return a[0]; }`
    );
    const calls = callees.map((_, index) => `result.values[${index}] = f${index}();`).join(' ');
    const refusal = refusalOf(stageOf(callees.join('\n'), calls));
    expect(refusal.message).toContain('expected at most 4194304 lanes, found 4200000');
  });

  it('count an array of structs with their members multiplied out', () => {
    const refusal = refusalOf(stageOf('struct Pair { vec4 a; vec4 b; }; Pair pairs[200000];', ''));
    expect(refusal.message).toContain('found 1600000');
  });

  it('counts a struct nested in itself twice over at each level once per level', () => {
    const levels = Array.from({ length: 22 }, (_, level) =>
      level === 0
        ? 'struct S0 { uint a; uint b; };'
        : `struct S${level} { S${level - 1} a; S${level - 1} b; };`
    ).join('\n');
    const started = performance.now();
    const refusal = refusalOf(stageOf(levels, 'S21 deep;'));
    expect(refusal.message).toContain('found 4194304');
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('builds the reader of a buffer struct nested in itself twice over once per level', () => {
    const levels = Array.from({ length: 20 }, (_, level) =>
      level === 0
        ? 'struct S0 { uint a; uint b; };'
        : `struct S${level} { S${level - 1} a; S${level - 1} b; };`
    ).join('\n');
    const buffer = 'layout(set = 0, binding = 1, std430) buffer Deep { S19 s; } deep;';
    const started = performance.now();
    expect(compiled(stageOf(`${levels}\n${buffer}`, 'deep.s;')).program).toBeDefined();
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('let a program of ordinary size compile', () => {
    const { program } = compiled(
      stageOf(
        'shared uint lanes[1024]; uvec4 table[256];',
        'uint local[512]; result.values[0] = local[1];',
        64
      )
    );
    expect(program).toBeDefined();
  });
});

describe('the shared values of one workgroup', () => {
  it('refuse a shared array past the budget', () => {
    const refusal = refusalOf(stageOf('shared uvec4 tile[300000];', ''));
    expect(refusal.kind).toBe('unsupported');
    expect(refusal.message).toContain('tile');
    expect(refusal.message).toContain('expected at most 1048576 lanes, found 1200000');
  });
});

describe('a workgroup whose main waits', () => {
  const waiting = (size: number, lanes: number) =>
    stageOf('', `uint held[${lanes}]; barrier(); result.values[0] = held[0];`, size);
  const bind = { set: 0, binding: 0, buffer: new ArrayBuffer(4) };

  it('refuses a dispatch that would hold more lanes than the budget at once', () => {
    const { program } = compiled(waiting(1024, 20000));
    const run = () => dispatchCompute(program!, { groups: [1, 1, 1], bindings: [bind] });
    expect(run).toThrow(ComputeDispatchError);
    expect(run).toThrow('expected at most 16777216 lanes, found 20484096');
  });

  it('runs a workgroup that holds fewer', () => {
    const { program } = compiled(waiting(64, 20000));
    const { statistics } = dispatchCompute(program!, { groups: [1, 1, 1], bindings: [bind] });
    expect(statistics.invocations).toBe(64);
  });
});

describe('the zero values a compile builds', () => {
  it('count each nested struct, not only its lanes, against the compile work', () => {
    const depth = 200;
    const structs = Array.from({ length: depth }, (_, index) =>
      index === 0 ? 'struct S0 { float v; };' : `struct S${index} { S${index - 1} m; };`
    ).join('\n');
    const locals = Array.from({ length: 6000 }, (_, index) => `S${depth - 1} l${index};`).join('\n');
    const refusal = refusalOf(stageOf(structs, locals));
    expect(refusal.kind).toBe('unsupported');
    expect(refusal.message).toContain('compile work');
  });
});

describe('a workgroup whose main waits on nested structs', () => {
  it('counts the arrays each invocation holds, not only its lanes', () => {
    const structs = Array.from({ length: 10 }, (_, index) =>
      index === 0 ? 'struct S0 { float v; };' : `struct S${index} { S${index - 1} m; };`
    ).join('\n');
    const { program } = compiled(
      stageOf(
        structs,
        'S9 held[1000]; barrier(); result.values[0] = uint(held[0].m.m.m.m.m.m.m.m.m.v);',
        1024
      )
    );
    const bind = { set: 0, binding: 0, buffer: new ArrayBuffer(4) };
    const run = () => dispatchCompute(program!, { groups: [1, 1, 1], bindings: [bind] });
    expect(run).toThrow(ComputeDispatchError);
  });
});

const NO_STRUCTS: StructOf = () => undefined;

const POSITION = { file: 'budget.glsl', line: 2, column: 1 };

/** A struct of 1 + 4 * 4 = 17 lanes, past the 16 a walk costs nothing for, and 6 arrays. */
const wide: StructNode = {
  kind: 'struct',
  name: 'Wide',
  members: [
    { name: 'one', type: 'float' },
    { name: 'rest', type: 'vec4', arraySize: 4 },
  ],
  position: POSITION,
};

const structOf: StructOf = (type) => (type === 'Wide' ? wide : undefined);

describe('walkStepsOf', () => {
  it('costs nothing for a value of 16 lanes or fewer', () => {
    expect(walkStepsOf('mat4', undefined, NO_STRUCTS)).toBe(0);
    expect(walkStepsOf('float', 16, NO_STRUCTS)).toBe(0);
  });

  it('costs its lanes and the header of its array past 16 lanes', () => {
    expect(walkStepsOf('float', 17, NO_STRUCTS)).toBe(17 + 4);
  });

  it('counts every array of an array of vectors', () => {
    expect(walkStepsOf('vec4', 5, NO_STRUCTS)).toBe(20 + 6 * 4);
  });

  it('counts the members of a struct, and the arrays its zero value builds', () => {
    expect(walkStepsOf('Wide', undefined, structOf)).toBe(17 + 6 * 4);
  });

  it('refuses a type that is neither a value type nor a struct', () => {
    expect(() => walkStepsOf('sampler2D', undefined, NO_STRUCTS)).toThrow(
      'expected a value type or a struct, got sampler2D'
    );
  });
});

describe('runtimeWalkStepsOf', () => {
  it('costs nothing for a length that holds 16 lanes or fewer', () => {
    expect(runtimeWalkStepsOf('uint', NO_STRUCTS)(16)).toBe(0);
    expect(runtimeWalkStepsOf('uint', NO_STRUCTS)(0)).toBe(0);
  });

  it('costs the lanes and the array header past 16 lanes', () => {
    expect(runtimeWalkStepsOf('uint', NO_STRUCTS)(17)).toBe(17 + 4);
  });

  it('counts the array of each element that is a vector', () => {
    expect(runtimeWalkStepsOf('vec4', NO_STRUCTS)(5)).toBe(20 + (1 + 5) * 4);
  });
});

describe('LaneBudget', () => {
  const add = (budget: LaneBudget, name: string, type: string, arraySize?: number) =>
    budget.add(name, type, arraySize, NO_STRUCTS, POSITION);

  it('totals the lanes of the declarations it counts', () => {
    const budget = new LaneBudget(10, 'main');
    add(budget, 'a', 'vec4');
    add(budget, 'b', 'float', 3);
    expect(budget.total).toBe(7);
  });

  it('counts the arrays the declarations build apart from the lanes', () => {
    const budget = new LaneBudget(10, 'main');
    add(budget, 'a', 'vec4');
    add(budget, 'b', 'float', 3);
    expect(budget.arrays).toBe(2);
  });

  it('counts the arrays of an inner budget in its outer one too', () => {
    const outer = new LaneBudget(100, 'every function');
    add(new LaneBudget(100, 'f', 0, outer), 'a', 'vec2', 3);
    expect(outer.arrays).toBe(4);
  });

  it('holds its lanes and an array header for each array', () => {
    const budget = new LaneBudget(100, 'main');
    add(budget, 'a', 'vec2', 3);
    expect(budget.heldLanes).toBe(6 + 4 * 4);
  });

  it('allows a declaration that reaches the limit', () => {
    const budget = new LaneBudget(8, 'main');
    add(budget, 'a', 'vec4');
    expect(() => add(budget, 'b', 'vec4')).not.toThrow();
  });

  it('refuses a declaration that passes the limit, naming it and the owner', () => {
    const budget = new LaneBudget(8, 'main');
    add(budget, 'a', 'vec4');
    add(budget, 'b', 'vec4');
    expect(() => add(budget, 'c', 'float')).toThrow(
      expect.objectContaining({
        name: 'ComputeRefusal',
        kind: 'unsupported',
        reason: 'c in main: expected at most 8 lanes, found 9',
      })
    );
  });

  it('leaves the total as it was after a refusal', () => {
    const budget = new LaneBudget(4, 'main');
    add(budget, 'a', 'vec4');
    expect(() => add(budget, 'b', 'float')).toThrow(ComputeRefusal);
    expect(budget.total).toBe(4);
  });

  it('starts from the lanes another budget already holds', () => {
    const budget = new LaneBudget(6, 'main', 4);
    expect(() => add(budget, 'a', 'vec4')).toThrow('expected at most 6 lanes, found 8');
  });

  it('counts each declaration against the outer budget as well', () => {
    const outer = new LaneBudget(5, 'program');
    const inner = new LaneBudget(100, 'main', 0, outer);
    add(inner, 'a', 'vec4');
    expect(outer.total).toBe(4);
    expect(() => add(inner, 'b', 'vec2')).toThrow('b in program: expected at most 5 lanes, found 6');
  });
});
