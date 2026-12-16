import type { BlockNode, Statement } from './shaderTree.js';

/** The names one block declares, each standing for a `T`; a name it does not declare is found outside it. */
export class NameScope<T> {
  private readonly names = new Map<string, T>();

  constructor(private readonly enclosing?: NameScope<T>) {}

  declare(name: string, value: T): void {
    this.names.set(name, value);
  }

  /** Whether this block itself declares `name`, so that a second declaration redefines it. */
  declaresHere(name: string): boolean {
    return this.names.has(name);
  }

  /** What the nearest declaration of `name` stands for; a declaration of `undefined` hides any outer one. */
  find(name: string): T | undefined {
    return this.names.has(name) ? this.names.get(name) : this.enclosing?.find(name);
  }

  child(): NameScope<T> {
    return new NameScope(this);
  }
}

/**
 * Each block of `statement` and its scope: a `for`'s or a `switch`'s blocks share one (GLSL 4.60, 6.2).
 * @canonical The blocks of a GLSL statement with their scopes
 */
export function innerScopes<T>(statement: Statement, scope: NameScope<T>): [BlockNode, NameScope<T>][] {
  if (statement.kind === 'block') return [[statement, scope.child()]];
  if (statement.kind !== 'control flow') return [];
  switch (statement.flow) {
    case 'FLOW_OP_CASE':
    case 'FLOW_OP_DEFAULT':
      return statement.blocks.map((block) => [block, scope]);
    case 'FLOW_OP_FOR':
    case 'FLOW_OP_SWITCH': {
      const shared = scope.child();
      return statement.blocks.map((block) => [block, shared]);
    }
    default:
      return statement.blocks.map((block) => [block, scope.child()]);
  }
}
