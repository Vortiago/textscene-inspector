import type { FunctionNode } from '../shaderTree.js';
import { everyExpression, everyStatement, statementExpressions } from '../treeWalk.js';

export class FreshNames {
  private readonly taken = new Set<string>();
  /** The index each base's search resumes at: every lower index is taken. */
  private readonly nextIndex = new Map<string, number>();

  /** Reserves every name the definitions declare or read, so a new name hides none of them. */
  constructor(...definitions: FunctionNode[]) {
    for (const definition of definitions) this.reserve(definition);
  }

  private reserve(definition: FunctionNode): void {
    for (const argument of definition.arguments) this.taken.add(argument.name);
    for (const statement of everyStatement(definition.body)) {
      if (statement.kind === 'declaration')
        for (const declarator of statement.declarators) this.taken.add(declarator.name);
      for (const expression of statementExpressions(statement))
        for (const part of everyExpression(expression))
          if (part.kind === 'variable') this.taken.add(part.name);
    }
  }

  /** `lowered_<base>_<n>` for the first `n` no reserved name takes. */
  next(base: string): string {
    for (let index = this.nextIndex.get(base) ?? 1; ; index++) {
      const name = `lowered_${base}_${index}`;
      if (this.taken.has(name)) continue;
      this.taken.add(name);
      this.nextIndex.set(base, index + 1);
      return name;
    }
  }
}
