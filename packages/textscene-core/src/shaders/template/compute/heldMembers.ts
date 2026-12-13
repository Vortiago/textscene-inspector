import { boolean } from '../../language/lowering/nodes.js';
import type { BlockNode, Expression, Statement } from '../../language/shaderTree.js';
import { writes } from '../../language/assignment.js';
import { someIn, everyExpression, withExpressionsMapped } from '../../language/treeWalk.js';
import type { TemplateStageNode } from '../templateTree.js';

/** A pass holds no statement that a run with the held values never reaches. */
export function withHeldMembers(
  stage: TemplateStageNode,
  held: ReadonlyMap<string, boolean>
): TemplateStageNode {
  const declarations = stage.declarations.map((part) =>
    part.kind === 'function'
      ? { ...part, body: reachable(withExpressionsMapped(part.body, (read) => folded(read, held))) }
      : part
  );
  return { ...stage, declarations };
}

/** A held member as its constant, and `!`, `&&` and `||` over a constant as the value they reduce to. */
function folded(expression: Expression, held: ReadonlyMap<string, boolean>): Expression {
  if (expression.kind === 'field' && expression.owner.kind === 'variable') {
    const value = held.get(`${expression.owner.name}.${expression.name}`);
    return value === undefined ? expression : boolean(value, expression.position);
  }
  if (expression.kind !== 'operator') return expression;
  const [first, second] = expression.operands as [Expression, Expression | undefined];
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
  writes(expression) ||
  someIn(everyExpression(expression), (part) => part.kind === 'operator' && part.op === 'OP_CALL');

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
