import type { Scalar } from '../../language/shaderTree.js';
import type {
  BlockNode,
  ControlFlowNode,
  Expression,
  FunctionNode,
  Statement,
} from '../../language/shaderTree.js';
import { writtenTargets } from '../../language/assignment.js';
import { binaryLane } from '../../language/glslangArithmetic.js';
import type { ScalarKind } from '../../language/types.js';
import { everyStatement, statementExpressions, withSubExpressions } from '../../language/treeWalk.js';
import { constantScalar } from '../constantValue.js';
import { containsBarrier } from './sharedArrays.js';

/** A barrier needs the whole group in step, so a loop that holds one runs the same count in every invocation. */
const MOST_STEPS = 64;

/** `main` with each top-level loop that holds a barrier written out once a step, its count found here. */
export function withBarrierLoopsUnrolled(main: FunctionNode): FunctionNode {
  const known = new Map<string, Scalar>();
  const statements: Statement[] = [];
  for (const statement of main.body.statements) {
    if (statement.kind === 'control flow' && isLoop(statement) && containsBarrier(statement))
      statements.push(...unrolled(statement, known));
    else {
      remember(statement, known);
      statements.push(statement);
    }
  }
  return { ...main, body: { ...main.body, statements } };
}

const isLoop = (statement: ControlFlowNode) =>
  statement.flow === 'FLOW_OP_DO' || statement.flow === 'FLOW_OP_WHILE' || statement.flow === 'FLOW_OP_FOR';

/** Each step's body in order: a `do` runs its body before its first test, a `while` after. */
function unrolled(loop: ControlFlowNode, known: Map<string, Scalar>): Statement[] {
  if (loop.flow === 'FLOW_OP_FOR')
    throw new Error(
      `expected a barrier in a do or while loop, found one in a for loop at line ${loop.position.line}`
    );
  const [condition] = loop.expressions as [Expression];
  const body = loop.blocks[0]!;
  refuseJumpsAndDeclarations(body);
  const steps: Statement[] = [];
  let isFirst = loop.flow === 'FLOW_OP_DO';
  while (isFirst || valueOf(condition, known)) {
    if (steps.length >= MOST_STEPS * body.statements.length)
      throw new Error(
        `expected a barrier loop of at most ${MOST_STEPS} steps, at line ${loop.position.line}`
      );
    isFirst = false;
    for (const statement of body.statements) remember(statement, known);
    steps.push(...body.statements);
  }
  return steps;
}

/** The step's statements join `main`'s top level, so they may declare nothing and jump nowhere. */
function refuseJumpsAndDeclarations(body: BlockNode): void {
  for (const statement of everyStatement(body)) {
    if (
      statement.kind === 'control flow' &&
      ['FLOW_OP_BREAK', 'FLOW_OP_CONTINUE', 'FLOW_OP_RETURN'].includes(statement.flow)
    )
      throw new Error(`expected no jump in a barrier loop, found one at line ${statement.position.line}`);
  }
  for (const statement of body.statements)
    if (statement.kind === 'declaration')
      throw new Error(
        `expected no declaration in a barrier loop's body, found one at line ${statement.position.line}`
      );
}

/** Records the constant value `statement` gives a scalar, and forgets a value it changes some other way. */
function remember(statement: Statement, known: Map<string, Scalar>): void {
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
  const [target, value] = statement.operands as [Expression, Expression];
  const right = valueOf(value, known);
  if (right === undefined) return undefined;
  if (statement.op === 'OP_ASSIGN') return right;
  const left = valueOf(target, known);
  const binary = binaryLane(statement.op.replace('OP_ASSIGN_', 'OP_'), target.type as ScalarKind);
  return left === undefined || !binary ? undefined : binary(left, right);
}

/** The value of `expression` with each known variable read as its constant. */
function valueOf(expression: Expression, known: ReadonlyMap<string, Scalar>): Scalar | undefined {
  const substituted = withSubExpressions(expression, function substitute(part): Expression {
    if (part.kind === 'variable' && known.has(part.name))
      return { kind: 'constant', type: part.type, values: [known.get(part.name)!], position: part.position };
    return withSubExpressions(part, substitute);
  });
  if (substituted.kind === 'variable' && known.has(substituted.name)) return known.get(substituted.name);
  return constantScalar(substituted, () => undefined);
}
