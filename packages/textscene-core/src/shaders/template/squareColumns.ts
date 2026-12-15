import type { Expression, OperatorNode } from '../language/shaderTree.js';
import { lanesOf } from './squareBuilders.js';
import { nonSquareShape } from './squareShapes.js';

/** A column of a matrix of fewer rows than columns: its square holds zero lanes after the rows. */
export function isShortColumn(expression: Expression): expression is OperatorNode {
  if (expression.kind !== 'operator' || expression.op !== 'OP_INDEX') return false;
  const shape = nonSquareShape(expression.operands[0]!.type);
  return shape !== undefined && shape.rows < shape.columns;
}

/** A column of a short matrix reads as its rows, without the zero lanes of its square. */
export function squareIndex(original: OperatorNode, parts: OperatorNode): Expression {
  const { type, operands } = original;
  if (!isShortColumn(original)) return { ...parts, type };
  const shape = nonSquareShape(operands[0]!.type)!;
  return lanesOf({ ...parts, type: `vec${shape.columns}` }, shape.rows);
}
