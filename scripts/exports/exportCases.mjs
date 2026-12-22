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

/** A name in a type, as `Mixer` in `let mixer: Mixer`, runs nothing. */
const isBindingRead = (identifier) => !isPropertyName(identifier) && !ts.isTypeNode(identifier.parent);

/** The export a node names: a bound local or a namespace property read, unless `own` shadows the name. */
function exportNamed(node, { locals, namespaces }, own) {
  if (ts.isIdentifier(node))
    return isBindingRead(node) && !own.has(node.text) ? locals.get(node.text) : undefined;
  if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
    const namespace = node.expression.text;
    return namespaces.has(namespace) && !own.has(namespace) ? node.name.text : undefined;
  }
  return undefined;
}

/** Each name a binding declares: a plain name, or every name a destructuring pattern holds. */
const namesBoundBy = (name) =>
  ts.isIdentifier(name)
    ? [name.text]
    : name.elements.flatMap((element) => (ts.isOmittedExpression(element) ? [] : namesBoundBy(element.name)));

/** The names a node declares within itself, which shadow a helper or an import of the same name. */
function namesDeclaredIn(root) {
  const names = new Set();
  const visit = (node) => {
    if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isFunctionDeclaration(node)) &&
      node.name
    )
      for (const name of namesBoundBy(node.name)) names.add(name);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return names;
}

/** The exports a node reaches, directly or through the test file's own helpers in `helpers`. */
function exportsReached(root, bindings, helpers, found = new Set()) {
  const own = namesDeclaredIn(root);
  const visit = (node) => {
    const named = exportNamed(node, bindings, own);
    if (named) found.add(named);
    if (ts.isIdentifier(node) && isBindingRead(node) && !own.has(node.text))
      for (const name of helperNamed(node, helpers)?.reached ?? []) found.add(name);
    ts.forEachChild(node, visit);
  };
  visit(root);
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

/** A `name = value` outside the cases, as a `beforeEach` writes a shared `let`. */
const isAssignment = (node) =>
  ts.isBinaryExpression(node) &&
  node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
  ts.isIdentifier(node.left);

/** Each function or variable the test file declares outside its cases, with the exports its values reach. */
function helpersOf(sourceFile, bindings) {
  const helpers = new Map();
  const assignments = [];
  const visit = (node) => {
    // A case's own locals count through its body: shared, one name would carry its export to every case.
    if (ts.isCallExpression(node) && caseCount(node) > 0) return;
    if (isAssignment(node)) assignments.push(node);
    if (
      (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name)
    ) {
      const named = helpers.get(node.name.text) ?? [];
      const value = node.body ?? node.initializer;
      named.push({ scope: scopeOf(node.parent), sources: value ? [value] : [], reached: new Set() });
      helpers.set(node.name.text, named);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  for (const assignment of assignments) helperNamed(assignment.left, helpers)?.sources.push(assignment.right);
  for (let isGrowing = true; isGrowing;) {
    isGrowing = false;
    for (const helper of [...helpers.values()].flat()) {
      const reached = new Set();
      for (const source of helper.sources) exportsReached(source, bindings, helpers, reached);
      if (reached.size > helper.reached.size) {
        helper.reached = reached;
        isGrowing = true;
      }
    }
  }
  return helpers;
}

/** The `it` or `test` a callee such as `it.only.each` names, unless it skips its cases. */
function isLiveCaseCall(callee) {
  let at = callee;
  while (ts.isPropertyAccessExpression(at)) {
    if (SKIPPED_CASES.has(at.name.text)) return false;
    at = at.expression;
  }
  return ts.isIdentifier(at) && CASE_CALLS.has(at.text);
}

/** How many cases a call to `it` or `test` declares: each row of its `.each` table, else one. */
function caseCount(call) {
  const { expression } = call;
  if (ts.isTaggedTemplateExpression(expression))
    return isLiveCaseCall(expression.tag) ? templateTableRows(expression.template) : 0;
  if (!ts.isCallExpression(expression)) return isLiveCaseCall(expression) ? 1 : 0;
  return isLiveCaseCall(expression.expression) ? tableRows(expression.arguments[0]) : 0;
}

const withoutTypes = (node) =>
  ts.isAsExpression(node) || ts.isSatisfiesExpression(node) ? node.expression : node;

/** The innermost array literal the file declares under the name `identifier` reads, if any. */
function declaredArray(identifier) {
  let found;
  let foundScope;
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText() === identifier.text && node.initializer) {
      const value = withoutTypes(node.initializer);
      const scope = scopeOf(node.parent);
      const isInnermost = isWithin(identifier, scope) && (!foundScope || isWithin(scope, foundScope));
      if (ts.isArrayLiteralExpression(value) && isInnermost) [found, foundScope] = [value, scope];
    }
    ts.forEachChild(node, visit);
  };
  visit(identifier.getSourceFile());
  return found;
}

/** The rows of an `.each` table, a literal or an array the file declares, else one. */
function tableRows(table) {
  const rows = table && ts.isIdentifier(table) ? declaredArray(table) : table && withoutTypes(table);
  return rows && ts.isArrayLiteralExpression(rows) ? rows.elements.length : 1;
}

/** The rows of an `it.each` template table: each non-blank line after its header, and at least one. */
function templateTableRows(template) {
  const lines = template.getText().slice(1, -1).split('\n');
  const rows = lines.filter((line) => line.trim() !== '').length - 1;
  return Math.max(rows, 1);
}

/** A case's body: its function, else the helper named second, as `it(name, run, TIMEOUT)` passes. */
const caseBody = ({ arguments: args }) =>
  args.findLast((argument) => ts.isFunctionLike(argument)) ??
  (args[1] && ts.isIdentifier(args[1]) ? args[1] : undefined);

function countCases(sourceFile, bindings, counts) {
  const helpers = helpersOf(sourceFile, bindings);
  const visit = (node) => {
    const cases = ts.isCallExpression(node) ? caseCount(node) : 0;
    const body = cases ? caseBody(node) : undefined;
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
