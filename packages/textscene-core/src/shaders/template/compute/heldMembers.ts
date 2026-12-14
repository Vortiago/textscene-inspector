import { toInt32, toUint32 } from '../../../godot/variant/intWidth.js';
import { boolean } from '../../language/lowering/nodes.js';
import type { BlockNode, Expression, Scalar, Statement } from '../../language/shaderTree.js';
import { writtenTargets } from '../../language/assignment.js';
import { someIn, everyExpression, isCall, mapScoped } from '../../language/treeWalk.js';
import { constantScalar } from '../constantValue.js';
import type { TemplateStageNode } from '../templateTree.js';
import { scalar } from './computeCalls.js';

/** A pass holds no statement that a run with the held values never reaches. */
export function withHeldMembers(
  stage: TemplateStageNode,
  held: ReadonlyMap<string, Scalar>
): TemplateStageNode {
  const declarations = stage.declarations.map((part) => {
    if (part.kind !== 'function') return part;
    const parameters = part.arguments.map(({ name }) => name);
    const body = mapScoped(part.body, parameters, (read, hidden) => folded(read, held, hidden));
    return { ...part, body: reachable(body) };
  });
  return { ...stage, declarations };
}

/** Only the pass's fixed inputs can rule out a store before the lowering chooses its draw. */
function folded(
  expression: Expression,
  held: ReadonlyMap<string, Scalar>,
  hidden: ReadonlySet<string>
): Expression {
  if (
    expression.kind === 'field' &&
    expression.owner.kind === 'variable' &&
    !hidden.has(expression.owner.name)
  ) {
    const key = `${expression.owner.name}.${expression.name}`;
    const value = held.get(key);
    if (value === undefined) return expression;
    const { type, position } = expression;
    if (type === 'bool' && typeof value === 'boolean') return boolean(value, position);
    if (
      typeof value === 'number' &&
      ((type === 'uint' && toUint32(value) === value) || (type === 'int' && toInt32(value) === value))
    )
      return scalar(type, value, position);
    throw new Error(`expected a ${type} scalar for ${key}, got ${value}`);
  }
  if (expression.kind !== 'operator') return expression;
  const [first, second] = expression.operands as [Expression, Expression | undefined];
  if (
    expression.op === 'OP_CONSTRUCT' &&
    expression.type === 'bool' &&
    (first.type === 'uint' || first.type === 'int')
  ) {
    const value = constantScalar(expression, () => undefined);
    if (typeof value === 'boolean') return boolean(value, expression.position);
  }
  if (expression.op === 'OP_NOT' && isConstant(first)) return boolean(!first.values[0], expression.position);
  if (expression.op !== 'OP_AND' && expression.op !== 'OP_OR') return expression;
  const decides = expression.op === 'OP_OR';
  for (const [side, other] of [
    [first, second!],
    [second!, first],
  ] as const) {
    if (!isConstant(side)) continue;
    if (side.values[0] !== decides) return other;
    // GLSL runs the left operand before a deciding right one, so an effect there stays.
    return other === first && hasEffect(first) ? expression : boolean(decides, expression.position);
  }
  return expression;
}

const hasEffect = (expression: Expression): boolean =>
  someIn(everyExpression(expression), (part) => isCall(part) || writtenTargets(part).length > 0);

const isConstant = (expression: Expression): expression is Expression & { kind: 'constant' } =>
  expression.kind === 'constant' && expression.type === 'bool';

/** `body` with each `if` on a constant taken as its branch, and no statement after one that always leaves. */
function reachable(body: BlockNode): BlockNode {
  const statements: Statement[] = [];
  for (const statement of body.statements) {
    const kept = withBranchTaken(statement);
    statements.push(kept);
    if (alwaysLeaves(kept)) break;
  }
  return { ...body, statements };
}

function withBranchTaken(statement: Statement): Statement {
  if (statement.kind === 'block') return reachable(statement);
  if (statement.kind !== 'control flow') return statement;
  const [condition] = statement.expressions;
  if (statement.flow === 'FLOW_OP_IF' && condition && isConstant(condition)) {
    const taken = statement.blocks[condition.values[0] ? 0 : 1];
    return taken ? reachable(taken) : { kind: 'block', statements: [], position: statement.position };
  }
  return { ...statement, blocks: statement.blocks.map(reachable) };
}

/** A `return` or a `discard`, or a block that reaches one on every path. */
function alwaysLeaves(statement: Statement): boolean {
  if (statement.kind === 'block') return statement.statements.some(alwaysLeaves);
  return (
    statement.kind === 'control flow' &&
    (statement.flow === 'FLOW_OP_RETURN' || statement.flow === 'FLOW_OP_DISCARD')
  );
}
