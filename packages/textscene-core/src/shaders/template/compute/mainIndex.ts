import { perObject } from '@textscene/utils/perObject';
import { spendCompileWork } from '../../language/compileWork.js';
import { rootName, writtenNames, writtenTargets } from '../../language/assignment.js';
import type { BlockNode, Expression, FunctionNode, Statement } from '../../language/shaderTree.js';
import { everyExpression, statementBlocks, statementExpressions } from '../../language/treeWalk.js';
import { isLoop } from './barrierLoops.js';

/** The statement that holds an expression: its walk order, its block, and whether a loop repeats it. */
interface Site {
  readonly order: number;
  readonly block: BlockNode;
  readonly isLooped: boolean;
}

/** Where each expression of a `main` sits and where each name is written, found in one walk of it. */
class MainIndex {
  private readonly sites = new Map<Expression, Site>();
  private readonly parents = new Map<BlockNode, BlockNode>();
  /** Each block's declarators by name, with the value each starts at. */
  private readonly declared = new Map<BlockNode, Map<string, (Expression | undefined)[]>>();
  /** For each name, the earliest write to it by the block that declares it; `undefined` for none. */
  private readonly firstWrites = new Map<string, Map<BlockNode | undefined, number>>();
  /** The innermost block that declares each name, during the walk. */
  private readonly declaring = new Map<string, BlockNode[]>();
  /** The walk order at which each block starts and ends, so an outer block's span holds an inner one's. */
  private readonly spans = new Map<BlockNode, { readonly start: number; end: number }>();
  private order = 0;
  /** The names `main` takes, declares or writes, which can differ between invocations. */
  readonly own: ReadonlySet<string>;

  constructor(main: FunctionNode) {
    this.walk(main.body, false);
    this.own = new Set([
      ...main.arguments.map(({ name }) => name),
      ...[...this.declared.values()].flatMap((names) => [...names.keys()]),
      ...writtenNames(main.body),
    ]);
  }

  /** Whether `name` may be written before `part` reads it: earlier, or in a loop that repeats `part`. */
  isWrittenBefore(name: string, part: Expression): boolean {
    const writes = this.firstWrites.get(name);
    if (!writes) return false;
    const site = this.sites.get(part);
    for (const [binding, first] of writes) {
      const isInScope = binding === undefined || (site !== undefined && this.holds(binding, site.block));
      if (isInScope && (!site || site.isLooped || first < site.order)) return true;
    }
    return false;
  }

  /** The values the declarators of `name` start at in the blocks around `part`. */
  valuesAround(name: string, part: Expression): (Expression | undefined)[] {
    const site = this.sites.get(part);
    if (!site) return [];
    const values: (Expression | undefined)[] = [];
    for (let scope: BlockNode | undefined = site.block; scope; scope = this.parents.get(scope)) {
      spendCompileWork(1, part.position);
      for (const value of this.declared.get(scope)?.get(name) ?? []) values.push(value);
    }
    return values;
  }

  /** Whether `inner` is `outer` or a block inside it. */
  private holds(outer: BlockNode, inner: BlockNode): boolean {
    const [around, within] = [this.spans.get(outer)!, this.spans.get(inner)!];
    return around.start <= within.start && within.end <= around.end;
  }

  private walk(block: BlockNode, isLooped: boolean): void {
    const span = { start: this.order, end: this.order };
    this.spans.set(block, span);
    const names = this.declarationsOf(block);
    for (const name of names) this.declaringOf(name).push(block);
    for (const statement of block.statements) this.visit(statement, block, isLooped);
    for (const name of names) this.declaringOf(name).pop();
    span.end = this.order;
  }

  private declaringOf(name: string): BlockNode[] {
    const blocks = this.declaring.get(name) ?? [];
    this.declaring.set(name, blocks);
    return blocks;
  }

  private visit(statement: Statement, block: BlockNode, isOuterLooped: boolean): void {
    const isLooped = isOuterLooped || (statement.kind === 'control flow' && isLoop(statement));
    const site = { order: this.order++, block, isLooped };
    for (const expression of statementExpressions(statement))
      for (const part of everyExpression(expression)) {
        this.sites.set(part, site);
        for (const target of writtenTargets(part)) this.recordWrite(rootName(target), site.order);
      }
    for (const inner of statementBlocks(statement)) {
      this.parents.set(inner, block);
      this.walk(inner, isLooped);
    }
  }

  private recordWrite(name: string, order: number): void {
    const binding = this.declaring.get(name)?.at(-1);
    const writes = this.firstWrites.get(name) ?? new Map<BlockNode | undefined, number>();
    if (!writes.has(binding)) writes.set(binding, order);
    this.firstWrites.set(name, writes);
  }

  private declarationsOf(block: BlockNode): string[] {
    const byName = new Map<string, (Expression | undefined)[]>();
    for (const statement of block.statements)
      if (statement.kind === 'declaration')
        for (const { name, value } of statement.declarators) {
          const values = byName.get(name) ?? [];
          values.push(value);
          byName.set(name, values);
        }
    this.declared.set(block, byName);
    return [...byName.keys()];
  }
}

export const mainIndexOf = perObject((main: FunctionNode) => new MainIndex(main));
