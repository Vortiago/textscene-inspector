import type { CallNode, Expression, OperatorNode } from '../language/shaderTree.js';
import { builtInOverloads, operatorRow, resolvedOverload } from './glslRows.js';
import type { GlslShape } from './glslTypes.js';
import { laneOf, matrixOf, padded, repeatable, vectorOf, zero } from './squareBuilders.js';
import { mentionsNonSquare } from './squareOperator.js';
import { nonSquareShape, sideOf, squareType } from './squareShapes.js';

/** A function of the template keeps its call: a built-in takes the overload of the squares. */
export function squareCall(original: OperatorNode, parts: OperatorNode): Expression {
  const call = parts as CallNode;
  if (original.row.id === 'OP_CALL') return { ...call, type: squareType(call.type) };
  if (!mentionsNonSquare(original)) return call;
  if (call.function !== 'outerProduct') return withOverload(call, call.operands);
  return outerProductColumns(call, nonSquareShape(original.type)!);
}

/** Column j is `c * r[j]`, so an infinite lane of `c` or `r` puts no NaN in the padding. */
function outerProductColumns(call: CallNode, shape: GlslShape): Expression {
  const [column, row] = call.operands.map(repeatable) as [Expression, Expression];
  const side = sideOf(shape);
  const columns = Array.from({ length: shape.columns }, (_, index) => {
    const lane = laneOf(row, index);
    const product: Expression = {
      kind: 'operator',
      type: column.type,
      op: 'OP_MUL',
      row: operatorRow('OP_MUL', [column.type, lane.type], column.type),
      operands: [column, lane],
      position: call.position,
    };
    return padded(product, side);
  });
  const zeroColumn = vectorOf(side, [zero(column)]);
  return matrixOf(side, [...columns, ...Array.from({ length: side - shape.columns }, () => zeroColumn)]);
}

function withOverload(call: CallNode, operands: readonly Expression[]): Expression {
  const types = operands.map((operand) => operand.type);
  const row = resolvedOverload(builtInOverloads(call.function), types);
  if (!row) throw new Error(`expected a GLSL overload ${call.function}(${types.join(', ')}), found none`);
  return { ...call, operands, row, type: row.returns! };
}
