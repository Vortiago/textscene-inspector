import { spendCompileWork } from '../../language/compileWork.js';
import type { BlockNode, CallNode, Expression, FunctionNode, Statement } from '../../language/shaderTree.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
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

/** What a run of code does to images: the images it stores, loads, and loads after storing, in order. */
class Accesses {
  readonly stored = new Set<string>();
  readonly loaded = new Set<string>();
  readonly reloaded = new Set<string>();

  /** This run followed by `next`, whose images count against the compile work. */
  then(next: Accesses, position: SourcePosition): void {
    spendCompileWork(next.stored.size + 2 * next.loaded.size + next.reloaded.size, position);
    for (const image of next.reloaded) this.reloaded.add(image);
    for (const image of next.loaded) if (this.stored.has(image)) this.reloaded.add(image);
    for (const image of next.stored) this.stored.add(image);
    for (const image of next.loaded) this.loaded.add(image);
  }

  add({ image, isStore }: ImageAccess): void {
    if (isStore) this.stored.add(image);
    else {
      if (this.stored.has(image)) this.reloaded.add(image);
      this.loaded.add(image);
    }
  }
}

/** The accesses of each function `main` runs, each function read once however often it is called. */
class AccessSummaries {
  private readonly byName = new Map<string, FunctionNode[]>();
  private readonly summaries = new Map<string, Accesses>();

  constructor(functions: readonly FunctionNode[]) {
    for (const definition of functions) {
      const known = this.byName.get(definition.name);
      if (known) known.push(definition);
      else this.byName.set(definition.name, [definition]);
    }
  }

  ofFunction(name: string): Accesses {
    const known = this.summaries.get(name);
    if (known) return known;
    const accesses = new Accesses();
    // Set before the walk, so a call back into it, which GLSL forbids, reads nothing.
    this.summaries.set(name, accesses);
    for (const definition of this.byName.get(name) ?? [])
      accesses.then(this.ofBlock(definition.body), definition.position);
    return accesses;
  }

  private ofBlock(block: BlockNode): Accesses {
    const accesses = new Accesses();
    for (const statement of block.statements) accesses.then(this.ofStatement(statement), statement.position);
    return accesses;
  }

  // A loop runs twice, so a load that opens it follows the store that ends it.
  private ofStatement(statement: Statement): Accesses {
    const once = new Accesses();
    for (const expression of statementExpressions(statement)) this.ofExpression(expression, once);
    for (const block of statementBlocks(statement)) once.then(this.ofBlock(block), statement.position);
    if (statement.kind !== 'control flow' || !LOOPS.has(statement.flow)) return once;
    const twice = new Accesses();
    twice.then(once, statement.position);
    twice.then(once, statement.position);
    return twice;
  }

  private ofExpression(expression: Expression, into: Accesses): void {
    for (const part of subExpressions(expression)) this.ofExpression(part, into);
    if (!isCall(expression)) return;
    if (expression.row.id === 'OP_CALL') into.then(this.ofFunction(expression.function), expression.position);
    const access = accessOf(expression);
    if (access) into.add(access);
  }
}

/** The first image an invocation may load after storing to it; the branches of an `if` run in turn. */
export function imageLoadedAfterStore(program: ComputeProgram): string | undefined {
  const functions = program.stage.declarations.filter(
    (declaration): declaration is FunctionNode => declaration.kind === 'function'
  );
  const [first] = new AccessSummaries(functions).ofFunction('main').reloaded;
  return first;
}
