import ts from 'typescript';
import { sourceFileOf } from '../comments/commentBlocks.mjs';
import { hasModifier } from '../testOnlyExports.mjs';

const isCallableExpression = (node) =>
  !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isClassExpression(node));

/** The calls that return a function built around the one they take, so their constant holds behaviour. */
const FUNCTION_WRAPPERS = new Set([
  'perObject',
  'firstWith',
  'lastWith',
  'firstIndexWith',
  'memo',
  'forwardRef',
]);

/** A wrapper's name, called bare as `memo(…)` or through its namespace as `React.memo(…)`. */
const calledName = (callee) =>
  ts.isIdentifier(callee)
    ? callee.text
    : ts.isPropertyAccessExpression(callee)
      ? callee.name.text
      : undefined;

const wrapsFunction = (node) =>
  !!node && ts.isCallExpression(node) && FUNCTION_WRAPPERS.has(calledName(node.expression));

/** The function and class names a statement declares: a constant holds no behaviour a test runs. */
function callableNames(statement) {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap((d) =>
      ts.isIdentifier(d.name) && (isCallableExpression(d.initializer) || wrapsFunction(d.initializer))
        ? [d.name.text]
        : []
    );
  }
  const isCallable = ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement);
  return isCallable && statement.name ? [statement.name.text] : [];
}

function exportedNames(statement, callables) {
  if (ts.isExportAssignment(statement)) {
    const value = statement.expression;
    return isCallableExpression(value) ||
      wrapsFunction(value) ||
      (ts.isIdentifier(value) && callables.has(value.text))
      ? ['default']
      : [];
  }
  if (ts.isExportDeclaration(statement)) {
    const clause = statement.exportClause;
    if (statement.moduleSpecifier || statement.isTypeOnly || !clause || !ts.isNamedExports(clause)) return [];
    return clause.elements
      .filter((element) => !element.isTypeOnly && callables.has((element.propertyName ?? element.name).text))
      .map((element) => element.name.text);
  }
  if (
    !hasModifier(statement, ts.SyntaxKind.ExportKeyword) ||
    hasModifier(statement, ts.SyntaxKind.DeclareKeyword)
  ) {
    return [];
  }
  if (!hasModifier(statement, ts.SyntaxKind.DefaultKeyword)) return callableNames(statement);
  return ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) ? ['default'] : [];
}

/** The functions and classes a file declares and exports itself, in source order, an overloaded one once. */
export function callableExports(path, text) {
  const statements = sourceFileOf(path, text).statements;
  const callables = new Set(statements.flatMap(callableNames));
  return [...new Set(statements.flatMap((statement) => exportedNames(statement, callables)))];
}
