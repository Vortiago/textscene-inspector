const FUNCTION_TYPES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

/** @canonical Whether an ESLint node is a function */
export const isFunction = (node) => FUNCTION_TYPES.has(node?.type);

const TYPE_WRAPPERS = new Set([
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
  'ChainExpression',
]);

/** @canonical The expression inside TypeScript assertions and optional chains */
export function unwrapped(node) {
  let expression = node;
  while (TYPE_WRAPPERS.has(expression?.type)) expression = expression.expression;
  return expression;
}

/** @canonical The variable an ESLint identifier names, from `scope` outward, or nothing for a global */
export function variableOf(identifier, scope) {
  for (let at = scope; at; at = at.upper) {
    const variable = at.set.get(identifier.name);
    if (variable) return variable;
  }
  return undefined;
}
