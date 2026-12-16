import type { GlslangFolding } from './glslangFolding.js';
import { innerScopes, NameScope } from './nameScope.js';
import type { BlockNode, Expression, Statement } from './shaderTree.js';
import { everyExpression, statementExpressions } from './treeWalk.js';

/** The lanes of each `const` a block sees so far, by name, or nothing for another variable. */
export type ConstantScope = NameScope<readonly (number | boolean)[] | undefined>;

/** Binds in `folding` each read of a value-typed `const` in `body`, or in `outer`, to its folded value. */
export function bindConstantReads(
  body: BlockNode,
  folding: GlslangFolding,
  outer: ConstantScope = new NameScope()
): void {
  const scope = outer.child();
  for (const statement of body.statements) bindStatement(statement, scope, folding);
}

function bindStatement(statement: Statement, scope: ConstantScope, folding: GlslangFolding): void {
  if (statement.kind === 'declaration') {
    for (const declarator of statement.declarators) {
      if (declarator.value) bindReads(declarator.value, scope, folding);
      const isFolded = statement.isConst && declarator.arraySize === undefined && declarator.value;
      scope.declare(declarator.name, isFolded ? folding.lanesOf(declarator.value!) : undefined);
    }
    return;
  }
  for (const expression of statementExpressions(statement)) bindReads(expression, scope, folding);
  for (const [block, inner] of innerScopes(statement, scope))
    for (const each of block.statements) bindStatement(each, inner, folding);
}

/**
 * Binds each read in `expression` of a `const` that `scope` folds.
 * @canonical Bind the reads of folded constants in an expression
 */
export function bindReads(expression: Expression, scope: ConstantScope, folding: GlslangFolding): void {
  for (const part of everyExpression(expression)) {
    if (part.kind !== 'variable') continue;
    const lanes = scope.find(part.name);
    if (lanes) folding.bindConstant(part, lanes);
  }
}
