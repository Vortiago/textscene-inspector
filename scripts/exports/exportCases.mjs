import ts from 'typescript';
import { sourceFileOf } from '../comments/commentBlocks.mjs';
import { dynamicImportSpecifier, namesModule } from './untestedExports.mjs';

const CASE_CALLS = new Set(['it', 'test']);
const SKIPPED_CASES = new Set(['skip', 'todo']);

/** For each export of the module at `path`, the local names a test binds it to, and its namespaces. */
function bindingsOf(sourceFile, isModule) {
  const bindings = { locals: new Map(), namespaces: new Set() };
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && isModule(statement.moduleSpecifier.text))
      bindStaticImport(statement.importClause, bindings);
  }
  const visit = (node) => {
    const specifier = dynamicImportSpecifier(node);
    if (specifier !== undefined && isModule(specifier)) bindDynamicImport(node.name, bindings);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return bindings;
}

function bindStaticImport(clause, { locals, namespaces }) {
  if (clause?.name) locals.set(clause.name.text, 'default');
  const named = clause?.namedBindings;
  if (named && ts.isNamespaceImport(named)) namespaces.add(named.name.text);
  if (named && ts.isNamedImports(named))
    for (const element of named.elements)
      locals.set(element.name.text, (element.propertyName ?? element.name).text);
}

/** `const paints = await import(…)` binds a namespace, and `const { mix } = await import(…)` a local. */
function bindDynamicImport(name, { locals, namespaces }) {
  if (ts.isIdentifier(name)) namespaces.add(name.text);
  if (!ts.isObjectBindingPattern(name)) return;
  for (const element of name.elements)
    if (ts.isIdentifier(element.name))
      locals.set(element.name.text, (element.propertyName ?? element.name).text);
}

/** A property's own name, as `parse` in `JSON.parse` or `{ parse: 1 }`, reads no binding. */
const isPropertyName = (node) =>
  (ts.isPropertyAccessExpression(node.parent) || ts.isPropertyAssignment(node.parent)) &&
  node.parent.name === node;

/** The export a node names: a bound local, or a property read of a namespace import. */
function exportNamed(node, { locals, namespaces }) {
  if (ts.isIdentifier(node)) return isPropertyName(node) ? undefined : locals.get(node.text);
  if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression))
    return namespaces.has(node.expression.text) ? node.name.text : undefined;
  return undefined;
}

/** The exports a node reaches, directly or through the test file's own helpers in `helpers`. */
function exportsReached(node, bindings, helpers, found = new Set()) {
  const named = exportNamed(node, bindings);
  if (named) found.add(named);
  if (ts.isIdentifier(node) && !isPropertyName(node))
    for (const name of helperNamed(node, helpers)?.reached ?? []) found.add(name);
  ts.forEachChild(node, (child) => {
    exportsReached(child, bindings, helpers, found);
  });
  return found;
}

const isWithin = (node, outer) => node.pos >= outer.pos && node.end <= outer.end;

/** The innermost helper `identifier` can see by its name: two describe blocks may each declare one. */
function helperNamed(identifier, helpers) {
  let innermost;
  for (const helper of helpers.get(identifier.text) ?? []) {
    if (isWithin(identifier, helper.scope) && (!innermost || isWithin(helper.scope, innermost.scope)))
      innermost = helper;
  }
  return innermost;
}

const scopeOf = (node) => (ts.isBlock(node) || ts.isSourceFile(node) ? node : scopeOf(node.parent));

/** Each function or constant the test file declares outside its cases, with the exports it reaches. */
function helpersOf(sourceFile, bindings) {
  const helpers = new Map();
  const visit = (node) => {
    // A case's own locals count through its body: shared, one name would carry its export to every case.
    if (ts.isCallExpression(node) && caseCount(node) > 0) return;
    if (
      (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name)
    ) {
      const named = helpers.get(node.name.text) ?? [];
      named.push({ node, scope: scopeOf(node.parent), reached: new Set() });
      helpers.set(node.name.text, named);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  for (let isGrowing = true; isGrowing;) {
    isGrowing = false;
    for (const helper of [...helpers.values()].flat()) {
      const { node } = helper;
      const reached = exportsReached(node.body ?? node.initializer ?? node, bindings, helpers);
      if (reached.size > helper.reached.size) {
        helper.reached = reached;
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
  if (ts.isPropertyAccessExpression(expression) && SKIPPED_CASES.has(expression.name.text)) return 0;
  if (ts.isTaggedTemplateExpression(expression))
    return CASE_CALLS.has(calleeName(expression.tag)) ? templateTableRows(expression.template) : 0;
  if (!ts.isCallExpression(expression)) return CASE_CALLS.has(calleeName(expression)) ? 1 : 0;
  if (!CASE_CALLS.has(calleeName(expression.expression))) return 0;
  const [table] = expression.arguments;
  return table && ts.isArrayLiteralExpression(table) ? table.elements.length : 1;
}

/** The rows of an `it.each` template table: each non-blank line after its header, and at least one. */
function templateTableRows(template) {
  const lines = template.getText().slice(1, -1).split('\n');
  const rows = lines.filter((line) => line.trim() !== '').length - 1;
  return Math.max(rows, 1);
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
