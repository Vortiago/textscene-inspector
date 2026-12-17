import { glslShapeOf, isMatrixShape, shapeName, type GlslShape } from './glslTypes.js';

/** The side of the square that holds a matrix of this shape. */
export const sideOf = (shape: GlslShape): number => Math.max(shape.columns, shape.rows);

/** The shape of a matrix with more or fewer columns than rows, or nothing for any other type. */
export function nonSquareShape(type: string): GlslShape | undefined {
  const shape = glslShapeOf(type);
  return shape && isMatrixShape(shape) && shape.columns !== shape.rows ? shape : undefined;
}

/** The square type a non-square matrix type is held as, or `type` itself. */
export function squareType(type: string): string {
  const shape = nonSquareShape(type);
  if (!shape) return type;
  const side = sideOf(shape);
  return shapeName({ ...shape, columns: side, rows: side });
}

export const isMatrixType = (type: string): boolean => {
  const shape = glslShapeOf(type);
  return shape !== undefined && isMatrixShape(shape);
};

export const isVector = (type: string): boolean => {
  const shape = glslShapeOf(type);
  return shape !== undefined && shape.columns === 1 && shape.rows > 1;
};
