import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import type { Expression, OperatorNode } from '../language/shaderTree.js';
import { operatorRow } from './glslRows.js';
import { glslShapeOf } from './glslTypes.js';
import { isSumOfMatrices, squareArithmetic } from './squareArithmetic.js';
import { lanesOf, padded, repeatable } from './squareBuilders.js';
import { isShortColumn } from './squareColumns.js';
import { squareOperator } from './squareOperator.js';
import { nonSquareShape } from './squareShapes.js';

const binaryOf = (op: string) => op.replace('OP_ASSIGN_', 'OP_');

/** An assignment where its target or its value is a non-square matrix, or a column of one. */
export function squareAssignment(original: OperatorNode, parts: OperatorNode): Expression {
  if (isShortColumn(original.operands[0]!)) return squareColumnWrite(original, parts);
  const isCompound = original.op !== 'OP_ASSIGN';
  if (isCompound && nonSquareShape(original.type) && !isSumOfMatrices(original))
    return squareCompound(original, parts);
  return squareOperator(original, parts);
}

/** `m op= x` as `m = m op x`, whose value the arithmetic squares and pads as it does any other. */
function squareCompound(original: OperatorNode, parts: OperatorNode): Expression {
  const op = binaryOf(original.op);
  const types = original.operands.map((operand) => operand.type);
  const row = operatorRow(op, types, original.type);
  const value = squareArithmetic({ ...original, op, row }, { ...parts, op, row });
  return assigned(parts, repeatable(parts.operands[0]!), value);
}

/** A column of a matrix of fewer rows than columns, written in its rows: the lanes after them stay zero. */
function squareColumnWrite(original: OperatorNode, parts: OperatorNode): Expression {
  const [target, operand] = parts.operands as [Expression, Expression];
  const rows = lanesOf(
    target,
    nonSquareShape((original.operands[0] as OperatorNode).operands[0]!.type)!.rows
  );
  const stored = original.op === 'OP_ASSIGN' ? operand : combined(original, rows, operand);
  if (stored !== operand) repeatable(target);
  return assigned(parts, target, padded(stored, glslShapeOf(target.type)!.rows));
}

/** The column's rows `op` the operand, as `m[1] += v` adds them. */
function combined(original: OperatorNode, rows: Expression, operand: Expression): Expression {
  const op = binaryOf(original.op);
  const row = operatorRow(op, [rows.type, operand.type], rows.type);
  return {
    kind: 'operator',
    type: rows.type,
    op,
    row,
    operands: [rows, operand],
    position: original.position,
  };
}

function assigned(parts: OperatorNode, target: Expression, value: Expression): Expression {
  const row = operatorRow('OP_ASSIGN', [target.type, value.type], target.type);
  return { ...parts, op: 'OP_ASSIGN', row, type: target.type, operands: [target, value] };
}

/** `++` and `--` add one to the padding too, which no one reads back as zero. */
export function squareStep(original: OperatorNode, parts: OperatorNode): Expression {
  const type = original.operands[0]!.type;
  if (nonSquareShape(type))
    throw new ShadingLanguageError(
      `expected a ++ or -- of a vector or a square matrix, got ${type}`,
      original.position
    );
  return squareOperator(original, parts);
}
