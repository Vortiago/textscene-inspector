import type {
  BlockNode,
  ControlFlowNode,
  Expression,
  FunctionNode,
  Scalar,
  Statement,
} from '../../language/shaderTree.js';
import { spendCompileWork } from '../../language/compileWork.js';
import { everyStatement } from '../../language/treeWalk.js';
import { remember, valueOf } from './knownScalars.js';
import { containsBarrier } from './sharedArrays.js';

/** A barrier needs the whole group in step, so a loop holding one runs the same count in every invocation. */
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

export const isLoop = (statement: ControlFlowNode) =>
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
    for (const statement of body.statements) {
      spendCompileWork(1, statement.position);
      remember(statement, known);
    }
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
