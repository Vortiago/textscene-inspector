import ts from 'typescript';
import { sourceFileOf } from '../comments/commentBlocks.mjs';

const hasModifier = (node, kind) =>
  ts.getModifiers(node)?.some((modifier) => modifier.kind === kind) ?? false;

const isCallableExpression = (node) =>
  !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isClassExpression(node));

/** The function and class names a statement declares: a constant holds no behaviour a test runs. */
function callableNames(statement) {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap((d) =>
      ts.isIdentifier(d.name) && isCallableExpression(d.initializer) ? [d.name.text] : []
    );
  }
  const isCallable = ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement);
  return isCallable && statement.name ? [statement.name.text] : [];
}

function exportedNames(statement, callables) {
  if (ts.isExportAssignment(statement)) {
    const value = statement.expression;
    return isCallableExpression(value) || (ts.isIdentifier(value) && callables.has(value.text))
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

/** The functions and classes a file declares and exports itself, in source order. */
function callableExports(path, text) {
  const statements = sourceFileOf(path, text).statements;
  const callables = new Set(statements.flatMap(callableNames));
  return statements.flatMap((statement) => exportedNames(statement, callables));
}

/** The callable exports of `headText` that `baseText` lacks; a new file, with no base text, adds all. */
export function addedExports(path, baseText, headText) {
  const before = new Set(baseText === undefined ? [] : callableExports(path, baseText));
  return callableExports(path, headText).filter((name) => !before.has(name));
}
