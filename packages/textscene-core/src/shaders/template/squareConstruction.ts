import type { ConstantNode, Expression, OperatorNode } from '../language/shaderTree.js';
import { glslShapeOf, type GlslShape } from './glslTypes.js';
import {
  repeatable,
  columnOf,
  constant,
  lanesBetween,
  laneOf,
  matrixOf,
  padded,
  vectorOf,
  zero,
} from './squareBuilders.js';
import { squareOperator } from './squareOperator.js';
import { isMatrixType, nonSquareShape, sideOf, squareType } from './squareShapes.js';

/** The lanes of a constant of a non-square type, laid out as the lanes of its square. */
export function squareConstant(value: ConstantNode): ConstantNode {
  const shape = nonSquareShape(value.type);
  if (!shape) return value;
  const side = sideOf(shape);
  const values = Array.from({ length: side * side }, (_, lane) => {
    const column = Math.floor(lane / side);
    const row = lane % side;
    return column < shape.columns && row < shape.rows ? value.values[column * shape.rows + row]! : 0;
  });
  return { ...value, type: squareType(value.type), values };
}

/** A construction of a matrix: from a matrix, or GLSL 4.50, section 5.4.2, from scalars and vectors. */
export function squareConstruction(original: OperatorNode, parts: OperatorNode): Expression {
  if (isMatrixCast(original)) return squareMatrixCast(original, parts);
  const shape = nonSquareShape(original.type);
  if (!shape) return squareOperator(original, parts);
  const side = sideOf(shape);
  const operands = parts.operands;
  const columns =
    operands.length === 1 && !isMatrixType(operands[0]!.type)
      ? diagonalColumns(operands[0]!, shape)
      : filledColumns(operands, shape);
  const zeroColumn = vectorOf(side, [zero(original)]);
  return matrixOf(side, [...columns, ...Array.from({ length: side - columns.length }, () => zeroColumn)]);
}

/** One scalar gives the diagonal, as far as the matrix has columns and rows. */
function diagonalColumns(scalar: Expression, shape: GlslShape): Expression[] {
  repeatable(scalar);
  const side = sideOf(shape);
  const diagonal = Math.min(shape.columns, shape.rows);
  return Array.from({ length: shape.columns }, (_, column) =>
    column < diagonal
      ? vectorOf(
          side,
          Array.from({ length: side }, (_, row) => (row === column ? scalar : zero(scalar)))
        )
      : vectorOf(side, [zero(scalar)])
  );
}

/** Each column takes the next rows of the operands in order, and the last operand may have lanes to spare. */
function filledColumns(operands: readonly Expression[], shape: GlslShape): Expression[] {
  const side = sideOf(shape);
  let next = 0;
  let used = 0;
  return Array.from({ length: shape.columns }, () => {
    const runs: Expression[] = [];
    for (let need = shape.rows; need > 0;) {
      const operand = operands[next]!;
      const lanes = glslShapeOf(operand.type)!.rows;
      const taken = Math.min(need, lanes - used);
      if (taken < lanes) repeatable(operand);
      runs.push(lanesBetween(operand, used, used + taken));
      need -= taken;
      used += taken;
      if (used === lanes) [next, used] = [next + 1, 0];
    }
    if (runs.length === 1) return padded(runs[0]!, side);
    return vectorOf(side, [...runs, ...Array.from({ length: side - shape.rows }, () => zero(operands[0]!))]);
  });
}

/** A matrix built from one matrix, where either is non-square. */
function isMatrixCast(original: OperatorNode): boolean {
  const [source, ...rest] = original.operands;
  if (!source || rest.length > 0 || !isMatrixType(source.type)) return false;
  return nonSquareShape(original.type) !== undefined || nonSquareShape(source.type) !== undefined;
}

/** GLSL 4.50, section 5.4.2: each element the source lacks comes from the identity. */
function squareMatrixCast(original: OperatorNode, parts: OperatorNode): Expression {
  const target = glslShapeOf(original.type)!;
  const source = glslShapeOf(original.operands[0]!.type)!;
  const side = sideOf(target);
  const squared = repeatable(parts.operands[0]!);
  const element = (column: number, row: number): Expression =>
    column < source.columns && row < source.rows
      ? laneOf(columnOf(squared, column), row)
      : constant(original, column === row ? 1 : 0);
  const columns = Array.from({ length: side }, (_, column) =>
    vectorOf(
      side,
      Array.from({ length: side }, (_, row) =>
        column < target.columns && row < target.rows ? element(column, row) : constant(original, 0)
      )
    )
  );
  return { ...matrixOf(side, columns), position: original.position };
}
