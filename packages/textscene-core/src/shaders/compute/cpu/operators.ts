import { glslShapeOf, type GlslShape } from '../../template/glslTypes.js';
import { arithmeticLane, laneStorer, type Lane, type Value } from './lanes.js';
import { equalValues } from './values.js';

/** A binary operation on two evaluated operands. */
export type Binary = (a: Value, b: Value) => Value;

/** `fn` on each lane of a vector operand, or on a scalar operand itself. */
export function mapLanes<In extends Lane, Out extends Lane>(
  isScalar: boolean,
  fn: (lane: In) => Out
): (value: Value) => Value {
  if (isScalar) return fn as unknown as (value: Value) => Value;
  return (value) => {
    const lanes = value as In[];
    const out = new Array<Out>(lanes.length);
    for (let index = 0; index < lanes.length; index++) out[index] = fn(lanes[index]!);
    return out;
  };
}

/** `fn` on matching lanes; a scalar operand stands for each lane of the other. */
export function mapLanePairs<In extends Lane, Out extends Lane>(
  isLeftScalar: boolean,
  isRightScalar: boolean,
  fn: (a: In, b: In) => Out
): Binary {
  if (isLeftScalar && isRightScalar) return fn as unknown as Binary;
  if (isLeftScalar)
    return (a, b) => {
      const lanes = b as In[];
      const out = new Array<Out>(lanes.length);
      for (let index = 0; index < lanes.length; index++) out[index] = fn(a as In, lanes[index]!);
      return out;
    };
  if (isRightScalar)
    return (a, b) => {
      const lanes = a as In[];
      const out = new Array<Out>(lanes.length);
      for (let index = 0; index < lanes.length; index++) out[index] = fn(lanes[index]!, b as In);
      return out;
    };
  return (a, b) => {
    const lanes = a as In[];
    const others = b as In[];
    const out = new Array<Out>(lanes.length);
    for (let index = 0; index < lanes.length; index++) out[index] = fn(lanes[index]!, others[index]!);
    return out;
  };
}

export const shapeOf = (type: string): GlslShape => {
  const shape = glslShapeOf(type);
  if (!shape) throw new Error(`expected a value type, got ${type}`);
  return shape;
};

const isMatrix = (shape: GlslShape) => shape.columns > 1;

/** Whether a value of `shape` is one lane, held bare and not in an array. */
export const isScalarShape = (shape: GlslShape) => shape.columns * shape.rows === 1;

/** Column-major lane `row` of `column` in a matrix of `rows` rows. */
const at = (matrix: readonly number[], rows: number, column: number, row: number) =>
  matrix[column * rows + row]!;

/** The linear-algebra product of GLSL's `*` when either side is a matrix (GLSL 4.60, 5.10). */
function matrixProduct(left: GlslShape, right: GlslShape): Binary {
  const round = laneStorer(left.scalar);
  if (isMatrix(left) && isMatrix(right))
    return (a, b) =>
      Array.from({ length: right.columns * left.rows }, (_, lane) => {
        const column = Math.floor(lane / left.rows);
        const row = lane % left.rows;
        let sum = 0;
        for (let k = 0; k < left.columns; k++)
          sum = round(
            sum + round(at(a as number[], left.rows, k, row) * at(b as number[], right.rows, column, k))
          );
        return sum;
      });
  if (isMatrix(left))
    return (a, b) =>
      Array.from({ length: left.rows }, (_, row) => {
        let sum = 0;
        for (let k = 0; k < left.columns; k++)
          sum = round(sum + round(at(a as number[], left.rows, k, row) * (b as number[])[k]!));
        return sum;
      });
  return (a, b) =>
    Array.from({ length: right.columns }, (_, column) => {
      let sum = 0;
      for (let k = 0; k < right.rows; k++)
        sum = round(sum + round((a as number[])[k]! * at(b as number[], right.rows, column, k)));
      return sum;
    });
}

const COMPARISONS: Readonly<Record<string, (a: number, b: number) => boolean>> = {
  OP_LESS: (a, b) => a < b,
  OP_GREATER: (a, b) => a > b,
  OP_LESS_EQUAL: (a, b) => a <= b,
  OP_GREATER_EQUAL: (a, b) => a >= b,
};

/** The operation of `op` on `leftType` and `rightType`, or nothing for one it does not hold. */
export function binaryOperation(op: string, leftType: string, rightType: string): Binary | undefined {
  const left = glslShapeOf(leftType);
  const right = glslShapeOf(rightType);
  if (op === 'OP_EQUAL' || op === 'OP_NOT_EQUAL') return equality(op === 'OP_EQUAL', left, right);
  if (op === 'OP_XOR') return (a, b) => a !== b;
  const comparison = COMPARISONS[op];
  if (comparison) return comparison as Binary;
  if (!left || !right) return undefined;
  if (
    op === 'OP_MUL' &&
    (isMatrix(left) || isMatrix(right)) &&
    left.columns * left.rows > 1 &&
    right.columns * right.rows > 1
  )
    return matrixProduct(left, right);
  const lane = arithmeticLane(op, left.scalar);
  if (!lane) return undefined;
  return mapLanePairs(isScalarShape(left), isScalarShape(right), lane);
}

/** `==` or `!=`: two scalars compare directly, any other value lane by lane, member by member. */
function equality(isEqual: boolean, left: GlslShape | undefined, right: GlslShape | undefined): Binary {
  if (left && right && isScalarShape(left) && isScalarShape(right))
    return isEqual ? (a, b) => a === b : (a, b) => a !== b;
  return isEqual ? equalValues : (a, b) => !equalValues(a, b);
}

/** The operation of a unary operator on an operand of `type`. */
export function unaryOperation(op: string, type: string): ((value: Value) => Value) | undefined {
  if (op === 'OP_NOT') return (value) => !value;
  const shape = shapeOf(type);
  const round = laneStorer(shape.scalar);
  const isScalar = isScalarShape(shape);
  if (op === 'OP_NEGATE') return mapLanes(isScalar, (lane: number) => round(-lane));
  if (op === 'OP_BIT_INVERT') return mapLanes(isScalar, (lane: number) => round(~lane));
  return undefined;
}

/** `value + 1` or `value - 1` in each lane, for `++` and `--`. */
export function stepped(type: string, delta: number): (value: Value) => Value {
  const shape = shapeOf(type);
  const round = laneStorer(shape.scalar);
  return mapLanes(isScalarShape(shape), (lane: number) => round(lane + delta));
}
