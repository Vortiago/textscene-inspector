import type { Expression, Statement } from '../language/shaderTree.js';
import { everyExpression, statementExpressions } from '../language/treeWalk.js';

/**
 * The steps a statement spends on each run: one for itself and one for each part of its expressions.
 * @canonical The steps a GLSL statement spends on each run
 */
export const statementWork = (statement: Statement): number =>
  1 + expressionsWork(statementExpressions(statement));

/** One step for each part of the expressions, so a wide expression costs its width on every run. */
export function expressionsWork(expressions: readonly Expression[]): number {
  let work = 0;
  for (const expression of expressions) {
    const parts = everyExpression(expression);
    while (!parts.next().done) work++;
  }
  return work;
}
