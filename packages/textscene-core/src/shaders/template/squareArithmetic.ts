import { maxOf } from '../../godot/math/extremes.js';
import type { Expression, OperatorNode } from '../language/shaderTree.js';
import { constructorRow, operatorRow } from './glslRows.js';
import { glslShapeOf, type GlslShape } from './glslTypes.js';
import { columnOf, lanesOf, matrixOf, padded, repeatable, vectorOf, zero } from './squareBuilders.js';
import { squareOperator } from './squareOperator.js';
import { isMatrix, isVector, nonSquareShape, sideOf, squareType } from './squareShapes.js';

/** A sum, difference, product or quotient where an operand or the result is a non-square matrix. */
export function squareArithmetic(original: OperatorNode, parts: OperatorNode): Expression {
  if (original.op === 'OP_MUL') {
    const [left, right] = original.operands as [Expression, Expression];
    const leftShape = nonSquareShape(left.type);
    const rightShape = nonSquareShape(right.type);
    // `matrix * vector` reads as many lanes as the matrix has columns, `vector * matrix` as it has rows.
    if (leftShape && isVector(right.type))
      return squareVectorProduct(parts, 1, sideOf(leftShape), leftShape.rows);
    if (rightShape && isVector(left.type))
      return squareVectorProduct(parts, 0, sideOf(rightShape), rightShape.columns);
    if ((leftShape || rightShape) && isMatrix(left.type) && isMatrix(right.type))
      return squareMatrixProduct(original, parts);
  }
  const squared = squareOperator(original, parts);
  const shape = nonSquareShape(original.type);
  return shape && !isSumOfMatrices(original) ? zeroPadded(squared, shape) : squared;
}

/** Two matrices add to zeros where both have them: any other component-wise operation can fill them. */
export function isSumOfMatrices(node: OperatorNode): boolean {
  const op = node.op.replace('OP_ASSIGN_', 'OP_');
  return (op === 'OP_ADD' || op === 'OP_SUB') && node.operands.every((operand) => isMatrix(operand.type));
}

/** `matrix` with its zero padding set again: a zero row in each column, and zero columns after them. */
export function zeroPadded(matrix: Expression, shape: GlslShape): Expression {
  repeatable(matrix);
  const side = sideOf(shape);
  const columns = Array.from({ length: shape.columns }, (_, column) =>
    padded(lanesOf(columnOf(matrix, column), shape.rows), side)
  );
  const zeroColumn = vectorOf(side, [zero(matrix)]);
  return matrixOf(side, [...columns, ...Array.from({ length: side - shape.columns }, () => zeroColumn)]);
}

/** Two padded squares multiply to a square of their size, whose upper-left corner is a smaller result. */
function squareMatrixProduct(original: OperatorNode, parts: OperatorNode): Expression {
  const side = maxOf(parts.operands.map((operand) => glslShapeOf(operand.type)!.columns));
  const square = `mat${side}`;
  const operands = parts.operands.map((operand) => withSide(operand, side));
  const product: OperatorNode = {
    ...parts,
    operands,
    type: square,
    row: operatorRow('OP_MUL', [square, square], square),
  };
  const type = squareType(original.type);
  if (type === square) return product;
  const row = constructorRow(type, [square]);
  return {
    kind: 'operator',
    type,
    op: 'OP_CONSTRUCT',
    row,
    operands: [product],
    position: original.position,
  };
}

/** A square matrix as a larger one, whose extra elements the zeros of the other operand cancel. */
function withSide(matrix: Expression, side: number): Expression {
  const type = `mat${side}`;
  if (matrix.type === type) return matrix;
  const row = constructorRow(type, [matrix.type]);
  return { kind: 'operator', type, op: 'OP_CONSTRUCT', row, operands: [matrix], position: matrix.position };
}

/** The product with its vector operand padded to `size` lanes, read back as `lanes` lanes. */
function squareVectorProduct(parts: OperatorNode, vector: number, size: number, lanes: number): Expression {
  const operands = parts.operands.map((operand, index) =>
    index === vector ? padded(operand, size) : operand
  );
  const square = `vec${size}`;
  const types = operands.map((operand) => operand.type);
  const product: OperatorNode = {
    ...parts,
    operands,
    type: square,
    row: operatorRow('OP_MUL', types, square),
  };
  return lanesOf(product, lanes);
}
