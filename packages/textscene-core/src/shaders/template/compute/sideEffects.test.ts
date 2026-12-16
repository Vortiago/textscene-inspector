import { describe, expect, it } from 'vitest';
import { builtInCallOf, operatorOf, userCallOf, variableOf } from '../expressionNodes.testkit.js';
import { WriteFinder, writesMemory, writesOrCalls, writesPlace } from './sideEffects.js';

const image = variableOf('img', 'image2D');
const texel = variableOf('p', 'ivec2');
const colour = variableOf('c', 'vec4');
const counter = variableOf('n', 'uint');

const store = builtInCallOf('imageStore', [image, texel, colour]);
const load = builtInCallOf('imageLoad', [image, texel]);
const assignment = operatorOf('OP_ASSIGN', 'vec4', [colour, colour]);
const sum = operatorOf('OP_ADD', 'vec4', [colour, colour]);
const outCall = { ...userCallOf('split', 'void', [colour]), qualifiers: ['out'] as const };

describe('writesMemory', () => {
  it('holds for an image store', () => {
    expect(writesMemory(store)).toBe(true);
  });

  it('holds for a memory atomic', () => {
    expect(writesMemory(builtInCallOf('atomicAdd', [counter, counter]))).toBe(true);
  });

  it('holds for an image atomic', () => {
    const atomic = builtInCallOf('imageAtomicAdd', [variableOf('i', 'uimage2D'), texel, counter]);
    expect(writesMemory(atomic)).toBe(true);
  });

  it('does not hold for an image load', () => {
    expect(writesMemory(load)).toBe(false);
  });

  it('does not hold for a function of the template', () => {
    expect(writesMemory(userCallOf('shade', 'vec4', [colour]))).toBe(false);
  });
});

describe('writesPlace', () => {
  it('holds for an assignment', () => {
    expect(writesPlace(assignment)).toBe(true);
  });

  it('holds for a step', () => {
    expect(writesPlace(operatorOf('OP_POST_INCREMENT', 'uint', [counter]))).toBe(true);
  });

  it('holds for a call that passes a place to an out parameter', () => {
    expect(writesPlace(outCall)).toBe(true);
  });

  it('does not hold for a call whose parameters only read', () => {
    expect(writesPlace(userCallOf('shade', 'vec4', [colour]))).toBe(false);
  });

  it('does not hold for an operator that only reads', () => {
    expect(writesPlace(sum)).toBe(false);
  });

  it('does not hold for an assignment that sits inside the node, as only the node itself counts', () => {
    expect(writesPlace(operatorOf('OP_ADD', 'vec4', [assignment, colour]))).toBe(false);
  });

  it('does not hold for a variable', () => {
    expect(writesPlace(colour)).toBe(false);
  });
});

describe('writesOrCalls', () => {
  it('holds for an assignment', () => {
    expect(writesOrCalls(assignment)).toBe(true);
  });

  it('holds for a call of a function of the template, which may write any global', () => {
    expect(writesOrCalls(userCallOf('shade', 'vec4', [colour]))).toBe(true);
  });

  it('holds for an image store, which writes through its in operand', () => {
    expect(writesOrCalls(store)).toBe(true);
  });

  it('does not hold for a built-in that only reads', () => {
    expect(writesOrCalls(load)).toBe(false);
  });

  it('does not hold for an operator over a call, as only the node itself counts', () => {
    expect(writesOrCalls(operatorOf('OP_ADD', 'vec4', [userCallOf('shade', 'vec4', [colour]), colour]))).toBe(
      false
    );
  });

  it('does not hold for a variable', () => {
    expect(writesOrCalls(colour)).toBe(false);
  });
});

describe('WriteFinder', () => {
  it('finds a write deep in an expression', () => {
    const deep = operatorOf('OP_MUL', 'vec4', [sum, operatorOf('OP_ADD', 'vec4', [colour, assignment])]);
    expect(new WriteFinder().mayWrite(deep)).toBe(true);
  });

  it('finds a call of a function of the template inside an operand', () => {
    const nested = operatorOf('OP_ADD', 'vec4', [colour, userCallOf('shade', 'vec4', [colour])]);
    expect(new WriteFinder().mayWrite(nested)).toBe(true);
  });

  it('finds an image store inside an operand', () => {
    expect(new WriteFinder().mayWrite(operatorOf('OP_ADD', 'vec4', [colour, store]))).toBe(true);
  });

  it('finds nothing in an expression that only reads', () => {
    expect(new WriteFinder().mayWrite(operatorOf('OP_MUL', 'vec4', [sum, load]))).toBe(false);
  });

  it('gives the same answer when it is asked again for a node', () => {
    const finder = new WriteFinder();
    const nested = operatorOf('OP_ADD', 'vec4', [colour, assignment]);
    expect([finder.mayWrite(nested), finder.mayWrite(nested)]).toEqual([true, true]);
  });

  it('finds nothing in a variable', () => {
    expect(new WriteFinder().mayWrite(colour)).toBe(false);
  });
});
