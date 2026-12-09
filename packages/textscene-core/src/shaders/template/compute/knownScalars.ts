import { writtenTargets } from '../../language/assignment.js';
import { binaryLane } from '../../language/glslangArithmetic.js';
import type { Expression, Scalar, Statement } from '../../language/shaderTree.js';
import type { ScalarKind } from '../../language/types.js';
import { statementExpressions, withExpressionsMapped, withSubExpressions } from '../../language/treeWalk.js';
import { block } from '../../language/lowering/nodes.js';
import { scalar } from './computeCalls.js';
import { constantScalar } from '../constantValue.js';

/** Records the constant value `statement` gives a scalar, and forgets a value it changes some other way. */
export function remember(statement: Statement, known: Map<string, Scalar>): void {
  if (statement.kind === 'declaration') {
    for (const { name, value } of statement.declarators)
      setOrForget(known, name, value && valueOf(value, known));
    return;
  }
  for (const expression of statementExpressions(statement))
    for (const target of writtenTargets(expression)) {
      if (target.kind !== 'variable') continue;
      const isPlainStatement = statement.kind === 'operator' && expression === statement;
      setOrForget(known, target.name, isPlainStatement ? assignedValue(statement, known) : undefined);
    }
}

function setOrForget(known: Map<string, Scalar>, name: string, value: Scalar | undefined): void {
  if (value === undefined) known.delete(name);
  else known.set(name, value);
}

/** The value `target op= value` leaves in its target, when both sides are known. */
function assignedValue(
  statement: Statement & { kind: 'operator' },
  known: Map<string, Scalar>
): Scalar | undefined {
  const [target, value] = statement.operands as [Expression, Expression | undefined];
  if (!value) return undefined;
  const right = valueOf(value, known);
  if (right === undefined) return undefined;
  if (statement.op === 'OP_ASSIGN') return right;
  const left = valueOf(target, known);
  const binary = binaryLane(statement.op.replace('OP_ASSIGN_', 'OP_'), target.type as ScalarKind);
  return left === undefined || !binary ? undefined : binary(left, right);
}

/** The value of `expression` with each known variable read as its constant. */
export function valueOf(expression: Expression, known: ReadonlyMap<string, Scalar>): Scalar | undefined {
  const substituted = withSubExpressions(expression, function substitute(part): Expression {
    if (part.kind === 'variable' && known.has(part.name))
      return { kind: 'constant', type: part.type, values: [known.get(part.name)!], position: part.position };
    return withSubExpressions(part, substitute);
  });
  if (substituted.kind === 'variable' && known.has(substituted.name)) return known.get(substituted.name);
  return constantScalar(substituted, () => undefined);
}

/** `statement` with the local ids of the invocation `local` of a group as constants. */
export function withLocalIds(
  statement: Statement,
  ids: readonly [number, number, number],
  local: number
): Statement {
  const constant = (part: Expression) => (value: number) => scalar('uint', value, part.position);
  const mapped = withExpressionsMapped(block([statement], statement.position), (part) => {
    if (part.kind === 'variable' && part.name === 'gl_LocalInvocationIndex') return constant(part)(local);
    if (
      part.kind === 'member' &&
      part.owner.kind === 'variable' &&
      part.owner.name === 'gl_LocalInvocationID' &&
      part.name.length === 1
    )
      return constant(part)(ids['xyz'.indexOf(part.name)]!);
    return part;
  });
  return mapped.statements[0]!;
}
