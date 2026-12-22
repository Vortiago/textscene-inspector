import ts from 'typescript';
import { sourceFileOf } from '../comments/commentBlocks.mjs';
import { dynamicImportSpecifier, namesModule } from './untestedExports.mjs';

const CASE_CALLS = new Set(['it', 'test']);
const SUITE_CALLS = new Set(['describe', 'suite']);
const SKIPPED_CASES = new Set(['skip', 'todo']);

/** Rows only a run knows, as in `it.each(Object.entries(TABLE))`. Counting them low fails a tested export. */
const UNKNOWN_ROWS = Infinity;

/** The calls that run a callback per element, so the cases they declare repeat a number only a run knows. */
const CASE_LOOPS = new Set(['forEach', 'map', 'flatMap']);

/** The names and namespaces a test binds the module's exports to, and its dynamic imports of it. */
function bindingsOf(sourceFile, isModule) {
  const bindings = { locals: new Map(), namespaces: new Set(), imports: new Set() };
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && isModule(statement.moduleSpecifier.text))
      bindStaticImport(statement.importClause, bindings);
  }
  const visit = (node) => {
    const specifier = dynamicImportSpecifier(node);
    if (specifier !== undefined && isModule(specifier)) bindDynamicImport(node, bindings);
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
function bindDynamicImport(declaration, { locals, namespaces, imports }) {
  const { name } = declaration;
  imports.add(declaration);
  if (ts.isIdentifier(name)) namespaces.add(name.text);
  if (!ts.isObjectBindingPattern(name)) return;
  for (const element of name.elements)
    if (ts.isIdentifier(element.name))
      locals.set(element.name.text, (element.propertyName ?? element.name).text);
}

/** A property's own name, as `parse` in `JSON.parse` or `{ parse: 1 }`, reads no binding. */
const isPropertyName = (node) =>
  ((ts.isPropertyAccessExpression(node.parent) ||
    ts.isPropertyAssignment(node.parent) ||
    ts.isMethodDeclaration(node.parent) ||
    ts.isPropertyDeclaration(node.parent) ||
    ts.isJsxAttribute(node.parent)) &&
    node.parent.name === node) ||
  (ts.isBindingElement(node.parent) && node.parent.propertyName === node);

/** A class's `extends` clause, which TypeScript models as a type node, runs its base class. */
const isClassExtends = (node) =>
  ts.isExpressionWithTypeArguments(node) &&
  node.parent.token === ts.SyntaxKind.ExtendsKeyword &&
  ts.isClassLike(node.parent.parent);

/** A name in a type, as `Mixer` in `let mixer: Mixer`, runs nothing. */
const isTypePosition = (identifier) => ts.isTypeNode(identifier.parent) && !isClassExtends(identifier.parent);

/** A name a declaration binds, as `mix` in `const { mix } = await import(…)`, reads nothing. */
const isDeclaredName = (identifier) =>
  (ts.isVariableDeclaration(identifier.parent) ||
    ts.isBindingElement(identifier.parent) ||
    ts.isParameter(identifier.parent)) &&
  identifier.parent.name === identifier;

const isBindingRead = (identifier) =>
  !isPropertyName(identifier) && !isDeclaredName(identifier) && !isTypePosition(identifier);

/** The export a node names: a bound local, or a property read of a namespace import. */
function exportNamed(node, { locals, namespaces }) {
  if (ts.isIdentifier(node)) return locals.get(node.text);
  if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression))
    return namespaces.has(node.expression.text) ? node.name.text : undefined;
  return undefined;
}

/** Each name a binding declares: a plain name, or every name a destructuring pattern holds. */
const namesBoundBy = (name) =>
  ts.isIdentifier(name)
    ? [name.text]
    : name.elements.flatMap((element) => (ts.isOmittedExpression(element) ? [] : namesBoundBy(element.name)));

const declarationsIn = (list) => (list && ts.isVariableDeclarationList(list) ? list.declarations : []);

const statementDeclarations = (statement) => {
  if (ts.isVariableStatement(statement)) return declarationsIn(statement.declarationList);
  return ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) ? [statement] : [];
};

/** The names a scope node declares itself: its parameters, statements or loop head. */
function scopeDeclarations(node) {
  if (ts.isFunctionLike(node)) return node.parameters;
  if (ts.isBlock(node)) return node.statements.flatMap(statementDeclarations);
  if (ts.isCaseBlock(node))
    return node.clauses.flatMap(({ statements }) => statements.flatMap(statementDeclarations));
  if (ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node))
    return declarationsIn(node.initializer);
  if (ts.isCatchClause(node)) return node.variableDeclaration ? [node.variableDeclaration] : [];
  return [];
}

/** A name a scope below `top` declares again, unless a dynamic import in `imports` binds the export. */
function isShadowed(identifier, top, imports) {
  for (let at = identifier; at !== top && at.parent;) {
    at = at.parent;
    const declarations = scopeDeclarations(at).filter((declaration) => !imports.has(declaration));
    if (declarations.some(({ name }) => name && namesBoundBy(name).includes(identifier.text))) return true;
  }
  return false;
}

/** The exports a node reaches, directly or through `helpers`. A local inside `root` hides a helper. */
function exportsReached(root, bindings, helpers, found = new Set()) {
  const visit = (node) => {
    const name = ts.isIdentifier(node)
      ? node
      : ts.isPropertyAccessExpression(node)
        ? node.expression
        : undefined;
    const isRead = !!name && ts.isIdentifier(name) && isBindingRead(name);
    // Any declaration above a name hides the import, as a describe block's `const mix = vi.fn()`.
    const isImportRead = isRead && !isShadowed(name, name.getSourceFile(), bindings.imports);
    const named = isImportRead ? exportNamed(node, bindings) : undefined;
    if (named) found.add(named);
    if (isRead && ts.isIdentifier(node) && !isShadowed(node, root, bindings.imports))
      for (const reached of helperNamed(node, helpers)?.reached ?? []) found.add(reached);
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
  ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken;

/** The names an assignment writes: a plain name, or each name of `({ mixed } = …)` or `[a, b] = …`. */
function assignedNames(target) {
  if (ts.isIdentifier(target)) return [target];
  if (ts.isArrayLiteralExpression(target)) return target.elements.flatMap(assignedNames);
  if (!ts.isObjectLiteralExpression(target)) return [];
  return target.properties.flatMap((property) =>
    ts.isShorthandPropertyAssignment(property)
      ? [property.name]
      : ts.isPropertyAssignment(property)
        ? assignedNames(property.initializer)
        : []
  );
}

/** Each function, class or variable a test file declares outside its cases, and the exports it reaches. */
function helpersOf(sourceFile, bindings) {
  const helpers = new Map();
  const assignments = [];
  const visit = (node) => {
    // A case's own locals count through its body: shared, one name would carry its export to every case.
    if (ts.isCallExpression(node) && caseCount(node) > 0) return;
    if (isAssignment(node)) assignments.push(node);
    const isDeclaration =
      ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isVariableDeclaration(node);
    // Each name of `const { mixed } = setup()` reaches what the whole value reaches.
    for (const name of isDeclaration && node.name ? namesBoundBy(node.name) : []) {
      const named = helpers.get(name) ?? [];
      const value = ts.isClassDeclaration(node) ? node : (node.body ?? node.initializer);
      named.push({ scope: scopeOf(node.parent), sources: value ? [value] : [], reached: new Set() });
      helpers.set(name, named);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  for (const assignment of assignments)
    for (const name of assignedNames(assignment.left))
      helperNamed(name, helpers)?.sources.push(assignment.right);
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

/** The function a call such as `it.only.each([…])(…)` or ``it.each`…`(…)`` names, past its table. */
function calleeOf({ expression }) {
  if (ts.isTaggedTemplateExpression(expression)) return expression.tag;
  return ts.isCallExpression(expression) ? expression.expression : expression;
}

/** The modifiers that take a condition, not a table, as `it.runIf(isLinux)`. */
const CONDITIONS = new Set(['runIf', 'skipIf']);

const takesCondition = (call) =>
  ts.isPropertyAccessExpression(call.expression) && CONDITIONS.has(call.expression.name.text);

/** The name and the modifiers of a callee, as `it`, `runIf` and `each` of `it.runIf(isLinux).each`. */
function calleeNames(callee) {
  const modifiers = [];
  let at = callee;
  while (ts.isPropertyAccessExpression(at) || (ts.isCallExpression(at) && takesCondition(at))) {
    if (ts.isPropertyAccessExpression(at)) modifiers.push(at.name.text);
    at = at.expression;
  }
  return { name: ts.isIdentifier(at) ? at.text : undefined, modifiers };
}

/** Whether `callee`, as `it.only.each`, calls one of `names` with any modifiers. */
const callsOneOf = (callee, names) => names.has(calleeNames(callee).name);

const isSkipped = (callee) => calleeNames(callee).modifiers.some((modifier) => SKIPPED_CASES.has(modifier));

/** How many times a call to `it` or `describe` runs its body: each row of its `.each` table, else one. */
function runCount(call) {
  const { expression } = call;
  if (isSkipped(calleeOf(call))) return 0;
  if (ts.isTaggedTemplateExpression(expression)) return templateTableRows(expression.template);
  if (!ts.isCallExpression(expression) || takesCondition(expression)) return 1;
  return tableRows(expression.arguments[0]);
}

const caseCount = (call) => (callsOneOf(calleeOf(call), CASE_CALLS) ? runCount(call) : 0);

const suiteRuns = (node) =>
  ts.isCallExpression(node) && callsOneOf(calleeOf(node), SUITE_CALLS) ? runCount(node) : 1;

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

const GROWING_CALLS = new Set(['push', 'unshift', 'splice']);

/** A table the file grows, as `ROWS.push(…)`, holds rows only a run knows. */
function isGrownInFile(identifier) {
  let isGrown = false;
  const visit = (node) => {
    isGrown ||=
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === identifier.text &&
      GROWING_CALLS.has(node.expression.name.text);
    if (!isGrown) ts.forEachChild(node, visit);
  };
  visit(identifier.getSourceFile());
  return isGrown;
}

/** The rows of an `.each` table: a literal or an array the file declares, else rows only a run knows. */
function tableRows(table) {
  if (!table) return 1;
  if (ts.isIdentifier(table) && isGrownInFile(table)) return UNKNOWN_ROWS;
  const rows = ts.isIdentifier(table) ? declaredArray(table) : withoutTypes(table);
  const isKnown = rows && ts.isArrayLiteralExpression(rows) && !rows.elements.some(ts.isSpreadElement);
  return isKnown ? rows.elements.length : UNKNOWN_ROWS;
}

/** A loop or a helper function around a case runs it once per pass or call, a number only a run knows. */
const loopRuns = (node) =>
  ts.isIterationStatement(node, false) ||
  (ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    CASE_LOOPS.has(node.expression.name.text)) ||
  isCaseHelper(node)
    ? UNKNOWN_ROWS
    : 1;

/** A function that is no suite's body, as `function itParses(input) { it(…) }`, runs once per call. */
const isCaseHelper = (node) =>
  ts.isFunctionLike(node) &&
  !(ts.isCallExpression(node.parent) && callsOneOf(calleeOf(node.parent), SUITE_CALLS));

/** The rows of an `it.each` template table: each non-blank line after its header, and at least one. */
function templateTableRows(template) {
  const lines = template.getText().slice(1, -1).split('\n');
  const rows = lines.filter((line) => line.trim() !== '').length - 1;
  return Math.max(rows, 1);
}

/** A case's body: its function, else a helper or namespace member second, as `it(name, run, TIMEOUT)`. */
const caseBody = ({ arguments: args }) =>
  args.findLast((argument) => ts.isFunctionLike(argument)) ??
  (args[1] && (ts.isIdentifier(args[1]) || ts.isPropertyAccessExpression(args[1])) ? args[1] : undefined);

/** Each case counts once for each run of the `describe` blocks around it, as `describe.each` repeats. */
function countCases(sourceFile, bindings, counts) {
  const helpers = helpersOf(sourceFile, bindings);
  const visit = (node, runs) => {
    // Not `=== 0`: a skipped suite under rows only a run knows gives `Infinity * 0`, which is NaN.
    if (!(runs > 0)) return;
    const cases = ts.isCallExpression(node) ? caseCount(node) : 0;
    const body = cases ? caseBody(node) : undefined;
    if (!body) {
      const innerRuns = runs * suiteRuns(node) * loopRuns(node);
      ts.forEachChild(node, (child) => visit(child, innerRuns));
      return;
    }
    for (const name of exportsReached(body, bindings, helpers))
      if (counts.has(name)) counts.set(name, counts.get(name) + cases * runs);
  };
  visit(sourceFile, 1);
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
