import { writtenArguments } from '../language/outArguments.js';
import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import type { ConstantNode, Expression, OperatorNode } from '../language/shaderTree.js';
import { swizzled } from '../language/swizzle.js';
import { everyExpression, isCall } from '../language/treeWalk.js';
import { constructorRow, namedRow } from './glslRows.js';
import { glslShapeOf } from './glslTypes.js';

const LANES = 'xyzw';

export const constant = (at: Expression, value: number): ConstantNode => ({
  kind: 'constant',
  type: 'float',
  values: [value],
  position: at.position,
});

export const zero = (at: Expression) => constant(at, 0);

export function vectorOf(size: number, operands: readonly Expression[]): Expression {
  return constructed(`vec${size}`, operands);
}

export function matrixOf(side: number, columns: readonly Expression[]): Expression {
  return constructed(`mat${side}`, columns);
}

function constructed(type: string, operands: readonly Expression[]): Expression {
  const row = constructorRow(
    type,
    operands.map((operand) => operand.type)
  );
  return { kind: 'operator', type, op: 'OP_CONSTRUCT', row, operands, position: operands[0]!.position };
}

/** `vector` with zero lanes after its own, up to `size`. */
export function padded(vector: Expression, size: number): Expression {
  const lanes = glslShapeOf(vector.type)!.rows;
  if (lanes >= size) return vector;
  return vectorOf(size, [vector, ...Array.from({ length: size - lanes }, () => zero(vector))]);
}

/** Lanes `from` up to `to` of `vector`, or `vector` itself when they are all its lanes. */
export function lanesBetween(vector: Expression, from: number, to: number): Expression {
  if (from === 0 && to >= glslShapeOf(vector.type)!.rows) return vector;
  return swizzle(vector, LANES.slice(from, to));
}

/** The first `lanes` lanes of `vector`, or `vector` itself when it has no more. */
export const lanesOf = (vector: Expression, lanes: number): Expression => lanesBetween(vector, 0, lanes);

export const laneOf = (vector: Expression, lane: number) => swizzle(vector, LANES[lane]!);

function swizzle(vector: Expression, letters: string): Expression {
  const member = swizzled(vector, letters);
  if (typeof member === 'string') throw new Error(`expected a swizzle of ${vector.type}, got: ${member}`);
  return member;
}

export function columnOf(matrix: Expression, column: number): OperatorNode {
  const side = glslShapeOf(matrix.type)!.rows;
  const index: ConstantNode = { kind: 'constant', type: 'int', values: [column], position: matrix.position };
  return {
    kind: 'operator',
    type: `vec${side}`,
    op: 'OP_INDEX',
    row: namedRow('OP_INDEX'),
    operands: [matrix, index],
    position: matrix.position,
  };
}

const WRITING_OPS = /^OP_(ASSIGN|INCREMENT|DECREMENT|POST_INCREMENT|POST_DECREMENT)/;

/** Whether `node` writes: an assignment, a step, a template function, a store or an out argument. */
function writes(node: Expression): boolean {
  if (node.kind !== 'operator') return false;
  if (WRITING_OPS.test(node.op)) return true;
  if (!isCall(node)) return false;
  return (
    node.row.id === 'OP_CALL' ||
    writtenArguments(node.function).length > 0 ||
    /^(atomic|imageAtomic|imageStore)/.test(node.function)
  );
}

/** `expression`, which the square form reads more than once: a write in it would happen again. */
export function repeatable(expression: Expression): Expression {
  for (const node of everyExpression(expression))
    if (writes(node))
      throw new ShadingLanguageError(
        `expected an operand the square form can read twice, but it evaluates ${callName(node)} more than once`,
        expression.position
      );
  return expression;
}

const callName = (node: Expression) => (isCall(node) ? `${node.function}()` : 'a write');
