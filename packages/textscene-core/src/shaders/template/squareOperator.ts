import type { Expression, OperatorNode } from '../language/shaderTree.js';
import { constructorRow, operatorRow } from './glslRows.js';
import { nonSquareShape, squareType } from './squareShapes.js';

export const mentionsNonSquare = (node: OperatorNode) =>
  [node.type, ...node.operands.map((operand) => operand.type)].some((type) => nonSquareShape(type));

/** An operator whose row names a non-square type gets the row of the square types. */
export function squareOperator(original: OperatorNode, parts: OperatorNode): Expression {
  const type = squareType(original.type);
  if (!mentionsNonSquare(original)) return { ...parts, type };
  const types = parts.operands.map((operand) => operand.type);
  const row =
    original.op === 'OP_CONSTRUCT' ? constructorRow(type, types) : operatorRow(original.op, types, type);
  return { ...parts, type, row };
}
