import type { Expression } from '../language/shaderTree.js';
import { everyExpression, everyExpressionIn } from '../language/treeWalk.js';
import type { TemplateDeclaration } from '../template/templateTree.js';

/** Every expression a declaration runs: a function's body, or a private global's initialisers. */
export function* declarationExpressions(declaration: TemplateDeclaration): Generator<Expression> {
  if (declaration.kind === 'function') yield* everyExpressionIn(declaration.body);
  if (declaration.kind !== 'global') return;
  for (const { value } of declaration.declarators) if (value) yield* everyExpression(value);
}
