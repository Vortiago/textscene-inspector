import type {
  CallNode,
  ConstantNode,
  Expression,
  OperatorNode,
  VariableNode,
} from '../language/shaderTree.js';
import { builtInOverloads, constructorRow, namedRow, operatorRow, resolvedOverload } from './glslRows.js';
import { squareType } from './squareShapes.js';

export const AT = { file: 't.glsl', line: 1, column: 1 };

export const variableOf = (name: string, type: string): VariableNode => ({
  kind: 'variable',
  type,
  name,
  position: AT,
});

export const intOf = (value: number): ConstantNode => ({
  kind: 'constant',
  type: 'int',
  values: [value],
  position: AT,
});

/** An operator node of `type` over `operands`, its row found as the parser finds it. */
export function operatorOf(op: string, type: string, operands: readonly Expression[]): OperatorNode {
  const types = operands.map((operand) => operand.type);
  const row = op === 'OP_CONSTRUCT' ? constructorRow(type, types) : operatorRow(op, types, type);
  return { kind: 'operator', type, op, row, operands, position: AT };
}

/** A call of a function the template declares. */
export function userCallOf(name: string, type: string, operands: readonly Expression[]): CallNode {
  return {
    kind: 'operator',
    op: 'OP_CALL',
    row: namedRow('OP_CALL'),
    function: name,
    rname: name,
    qualifiers: operands.map(() => 'in'),
    type,
    operands,
    position: AT,
  };
}

/** A call of a GLSL built-in, which holds the row of its overload. */
export function builtInCallOf(name: string, operands: readonly Expression[]): CallNode {
  const row = resolvedOverload(
    builtInOverloads(name),
    operands.map((operand) => operand.type)
  );
  if (!row) throw new Error(`expected a GLSL overload of ${name}, found none`);
  return {
    kind: 'operator',
    op: 'OP_CALL',
    row,
    function: name,
    rname: name,
    qualifiers: operands.map(() => 'in'),
    type: row.returns!,
    operands,
    position: AT,
  };
}

/** The node with each variable operand held as its square type, as the rewrite squares the parts first. */
export function squaredParts<Node extends OperatorNode>(original: Node): Node {
  const operands = original.operands.map((operand) =>
    operand.kind === 'variable' ? { ...operand, type: squareType(operand.type) } : operand
  );
  return { ...original, operands, type: squareType(original.type) };
}
