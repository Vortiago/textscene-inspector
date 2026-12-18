import ts from 'typescript';
import { sourceFileOf } from '../comments/commentBlocks.mjs';
import { namesModule } from './untestedExports.mjs';

const CASE_CALLS = new Set(['it', 'test']);

/** For each export of the module at `path`, the local names a test binds it to, and its namespaces. */
function bindingsOf(sourceFile, isModule) {
  const locals = new Map();
  const namespaces = new Set();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !isModule(statement.moduleSpecifier.text)) continue;
    const clause = statement.importClause;
    if (clause?.name) locals.set(clause.name.text, 'default');
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings))
      for (const element of bindings.elements)
        locals.set(element.name.text, (element.propertyName ?? element.name).text);
  }
  return { locals, namespaces };
}

/** The export a node names: a bound local, or a property read of a namespace import. */
function exportNamed(node, { locals, namespaces }) {
  if (ts.isIdentifier(node)) return locals.get(node.text);
  if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression))
    return namespaces.has(node.expression.text) ? node.name.text : undefined;
  return undefined;
}

/** The exports a node reaches, directly or through the test file's own helpers in `helpers`. */
function exportsReached(node, bindings, helpers, found = new Set()) {
  const named = exportNamed(node, bindings);
  if (named) found.add(named);
  if (ts.isIdentifier(node)) for (const name of helpers.get(node.text) ?? []) found.add(name);
  ts.forEachChild(node, (child) => {
    exportsReached(child, bindings, helpers, found);
  });
  return found;
}

/** Each function or constant the test file declares, with the exports it reaches, until none grows. */
function helpersOf(sourceFile, bindings) {
  const declared = [];
  const visit = (node) => {
    if (
      (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name)
    )
      declared.push(node);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  const helpers = new Map();
  for (let isGrowing = true; isGrowing;) {
    isGrowing = false;
    for (const node of declared) {
      const reached = exportsReached(node.body ?? node.initializer ?? node, bindings, helpers);
      if (reached.size > (helpers.get(node.name.text)?.size ?? 0)) {
        helpers.set(node.name.text, reached);
        isGrowing = true;
      }
    }
  }
  return helpers;
}

const calleeName = (callee) =>
  ts.isIdentifier(callee)
    ? callee.text
    : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)
      ? callee.expression.text
      : undefined;

/** How many cases a call to `it` or `test` declares: each row of a literal `.each` table, else one. */
function caseCount(call) {
  const { expression } = call;
  if (!ts.isCallExpression(expression)) return CASE_CALLS.has(calleeName(expression)) ? 1 : 0;
  if (!CASE_CALLS.has(calleeName(expression.expression))) return 0;
  const [table] = expression.arguments;
  return table && ts.isArrayLiteralExpression(table) ? table.elements.length : 1;
}

function countCases(sourceFile, bindings, counts) {
  const helpers = helpersOf(sourceFile, bindings);
  const visit = (node) => {
    const cases = ts.isCallExpression(node) ? caseCount(node) : 0;
    const body = cases ? node.arguments.findLast((argument) => ts.isFunctionLike(argument)) : undefined;
    if (!body) {
      ts.forEachChild(node, visit);
      return;
    }
    for (const name of exportsReached(body, bindings, helpers))
      if (counts.has(name)) counts.set(name, counts.get(name) + cases);
  };
  visit(sourceFile);
}

/** For each of `exports` of the module at `path`, the cases among `tests` that call it. */
export function casesCalling(path, exports, tests) {
  const counts = new Map(exports.map((name) => [name, 0]));
  for (const { path: testPath, text } of tests) {
    const sourceFile = sourceFileOf(testPath, text);
    const bindings = bindingsOf(sourceFile, (specifier) => namesModule(testPath, specifier, path));
    countCases(sourceFile, bindings, counts);
  }
  return counts;
}
