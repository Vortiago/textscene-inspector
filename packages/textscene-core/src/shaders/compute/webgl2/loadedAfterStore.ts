import type { CallNode, Expression, BlockNode, FunctionNode, Statement } from '../../language/shaderTree.js';
import { isCall, statementBlocks, statementExpressions, subExpressions } from '../../language/treeWalk.js';
import type { ComputeProgram } from '../computeProgram.js';

interface ImageAccess {
  readonly image: string;
  readonly isStore: boolean;
}

const LOOPS = new Set(['FLOW_OP_FOR', 'FLOW_OP_WHILE', 'FLOW_OP_DO']);

/** The access a call makes to an image variable, or nothing for any other call. */
function accessOf(call: CallNode): ImageAccess | undefined {
  const image = call.operands[0];
  if (image?.kind !== 'variable') return undefined;
  if (call.function === 'imageLoad') return { image: image.name, isStore: false };
  return call.function === 'imageStore' ? { image: image.name, isStore: true } : undefined;
}

/** The image accesses of the functions `main` runs, in the order one invocation could run them. */
class AccessWalk {
  private readonly active = new Set<string>();

  constructor(private readonly functions: readonly FunctionNode[]) {}

  *ofFunction(name: string): Generator<ImageAccess> {
    if (this.active.has(name)) return;
    this.active.add(name);
    for (const declaration of this.functions.filter((each) => each.name === name))
      yield* this.ofBlock(declaration.body);
    this.active.delete(name);
  }

  private *ofBlock(block: BlockNode): Generator<ImageAccess> {
    for (const statement of block.statements) yield* this.ofStatement(statement);
  }

  // A loop runs twice, so a load that opens it follows the store that ends it.
  private *ofStatement(statement: Statement): Generator<ImageAccess> {
    const passes = statement.kind === 'control flow' && LOOPS.has(statement.flow) ? 2 : 1;
    for (let pass = 0; pass < passes; pass++) {
      for (const expression of statementExpressions(statement)) yield* this.ofExpression(expression);
      for (const block of statementBlocks(statement)) yield* this.ofBlock(block);
    }
  }

  private *ofExpression(expression: Expression): Generator<ImageAccess> {
    for (const part of subExpressions(expression)) yield* this.ofExpression(part);
    if (!isCall(expression)) return;
    if (expression.row.id === 'OP_CALL') yield* this.ofFunction(expression.function);
    const access = accessOf(expression);
    if (access) yield access;
  }
}

/** The first image an invocation may load after storing to it; the branches of an `if` run in turn. */
export function imageLoadedAfterStore(program: ComputeProgram): string | undefined {
  const functions = program.stage.declarations.filter((declaration) => declaration.kind === 'function');
  const stored = new Set<string>();
  for (const { image, isStore } of new AccessWalk(functions).ofFunction('main')) {
    if (isStore) stored.add(image);
    else if (stored.has(image)) return image;
  }
  return undefined;
}
