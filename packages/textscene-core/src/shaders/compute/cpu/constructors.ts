import type { GlslShape } from '../../template/glslTypes.js';
import { convertedLane, type Lane, type Value } from './lanes.js';
import { shapeOf } from './operators.js';
import type { Evaluate } from './places.js';

const lanesOf = (value: Value): Lane[] => (Array.isArray(value) ? (value as Lane[]) : [value]);

const laneCount = (shape: GlslShape) => shape.columns * shape.rows;

/** A matrix from a matrix: the shared lanes kept, the rest from the identity (GLSL 4.60, 5.4.2). */
function resizedMatrix(from: GlslShape, to: GlslShape, value: Value): Value {
  const source = value as number[];
  return Array.from({ length: laneCount(to) }, (_, lane) => {
    const column = Math.floor(lane / to.rows);
    const row = lane % to.rows;
    if (column < from.columns && row < from.rows) return source[column * from.rows + row]!;
    return column === row ? 1 : 0;
  });
}

/** The constructor of `type` from operands of `operandTypes` (GLSL 4.60, 5.4.1 and 5.4.2). */
function constructor(type: string, operandTypes: readonly string[]): (operands: readonly Value[]) => Value {
  const target = shapeOf(type);
  const sources = operandTypes.map(shapeOf);
  const convert = (lane: Lane, from: GlslShape) => convertedLane(from.scalar, target.scalar, lane);
  const count = laneCount(target);
  if (sources.length === 1) {
    const source = sources[0]!;
    const isOneLane = laneCount(source) === 1;
    if (target.columns > 1 && source.columns > 1) return ([value]) => resizedMatrix(source, target, value!);
    if (target.columns > 1 && isOneLane)
      return ([value]) => {
        const lane = convert(lanesOf(value!)[0]!, source);
        return Array.from({ length: count }, (_, index) =>
          Math.floor(index / target.rows) === index % target.rows ? lane : 0
        );
      };
    if (isOneLane && count > 1)
      return ([value]) => Array<Lane>(count).fill(convert(lanesOf(value!)[0]!, source));
  }
  return (operands) => {
    const lanes: Lane[] = [];
    operands.forEach((operand, index) => {
      for (const lane of lanesOf(operand))
        if (lanes.length < count) lanes.push(convert(lane, sources[index]!));
    });
    return count === 1 ? lanes[0]! : lanes;
  };
}

/** The evaluation of `type` built from `parts`: each part is an operand of the type in `operandTypes`. */
export function construction(
  type: string,
  operandTypes: readonly string[],
  parts: readonly Evaluate[]
): Evaluate {
  const target = shapeOf(type);
  const isDirect =
    operandTypes.length === laneCount(target) &&
    operandTypes.every((operandType) => {
      const source = shapeOf(operandType);
      return laneCount(source) === 1 && source.scalar === target.scalar;
    });
  if (!isDirect) {
    const build = constructor(type, operandTypes);
    return (frame) => build(parts.map((part) => part(frame)));
  }
  const [a, b, c, d] = parts;
  switch (parts.length) {
    case 1:
      return a!;
    case 2:
      return (frame) => [a!(frame), b!(frame)];
    case 3:
      return (frame) => [a!(frame), b!(frame), c!(frame)];
    case 4:
      return (frame) => [a!(frame), b!(frame), c!(frame), d!(frame)];
    default:
      return (frame) => parts.map((part) => part(frame));
  }
}
