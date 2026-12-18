import { posix } from 'node:path';
import ts from 'typescript';
import { sourceFileOf } from '../comments/commentBlocks.mjs';

const withoutExtension = (path) => path.replace(/\.[cm]?[jt]sx?$/, '');

/** Whether `specifier`, written in `testPath`, names the module at `path`. */
export function namesModule(testPath, specifier, path) {
  if (!specifier.startsWith('.')) return false;
  const target = posix.normalize(posix.join(posix.dirname(testPath), specifier));
  return withoutExtension(target) === withoutExtension(path);
}

function namespaceReads(sourceFile, namespace) {
  const names = new Set();
  const visit = (node) => {
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      if (node.expression.text === namespace) names.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return names;
}

/** The specifier of the `await import('…')` a node declares a variable from, or undefined. */
export function dynamicImportSpecifier(node) {
  if (!ts.isVariableDeclaration(node) || !node.initializer) return undefined;
  let call = node.initializer;
  while (ts.isAwaitExpression(call) || ts.isParenthesizedExpression(call)) call = call.expression;
  if (!ts.isCallExpression(call) || call.expression.kind !== ts.SyntaxKind.ImportKeyword) return undefined;
  const [arg] = call.arguments;
  return arg && ts.isStringLiteral(arg) ? arg.text : undefined;
}

function dynamicImportNames(sourceFile, isModule) {
  const names = new Set();
  const visit = (node) => {
    const specifier = dynamicImportSpecifier(node);
    if (specifier !== undefined && isModule(specifier)) {
      if (ts.isIdentifier(node.name)) {
        for (const name of namespaceReads(sourceFile, node.name.text)) names.add(name);
      } else if (ts.isObjectBindingPattern(node.name)) {
        for (const element of node.name.elements)
          names.add((element.propertyName ?? element.name).getText(sourceFile));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return names;
}

/** The names a test imports from the module at `path`. */
function importedNames(path, { path: testPath, text }) {
  const sourceFile = sourceFileOf(testPath, text);
  const isModule = (specifier) => namesModule(testPath, specifier, path);
  const names = dynamicImportNames(sourceFile, isModule);
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !isModule(statement.moduleSpecifier.text)) continue;
    const clause = statement.importClause;
    if (clause?.name) names.add('default');
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) {
      for (const name of namespaceReads(sourceFile, bindings.name.text)) names.add(name);
    }
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) names.add((element.propertyName ?? element.name).text);
    }
  }
  return names;
}

/** The names of `exports` from the module at `path` that none of `tests`, its sibling tests, imports. */
export function untestedExports(path, exports, tests) {
  const imported = new Set(tests.flatMap((test) => [...importedNames(path, test)]));
  return exports.filter((name) => !imported.has(name));
}
