/** The calls that walk a list, each in one pass over its elements. */
export const LIST_SCANS = new Set([
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'indexOf',
  'lastIndexOf',
  'includes',
  'some',
  'every',
  'filter',
]);

export const PER_ELEMENT_CALLBACKS = new Set([
  ...LIST_SCANS,
  'map',
  'flatMap',
  'forEach',
  'reduce',
  'reduceRight',
  'sort',
]);

/** The shader tree walks that run a callback once per node of a tree a user program sets. */
const TREE_VISITORS = new Set([
  'rewriteFunction',
  'rewriteBlock',
  'mapScoped',
  'withExpressionsMapped',
  'mappedParts',
  'someIn',
  'variablesRead',
]);

/** The calls whose result is no longer than the list they are called on. */
const LENGTH_KEEPING_CALLS = new Set(['map', 'filter', 'slice']);

const LOOPS = new Set([
  'ForStatement',
  'ForOfStatement',
  'ForInStatement',
  'WhileStatement',
  'DoWhileStatement',
]);

const TYPE_WRAPPERS = new Set([
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'ChainExpression',
]);

const unwrapped = (node) => (TYPE_WRAPPERS.has(node.type) ? unwrapped(node.expression) : node);

export const isFunction = (node) =>
  node.type === 'ArrowFunctionExpression' ||
  node.type === 'FunctionExpression' ||
  node.type === 'FunctionDeclaration';

const isWithin = (node, outer) => node.range[0] >= outer.range[0] && node.range[1] <= outer.range[1];

export const methodNameOf = (call) =>
  call.type === 'CallExpression' &&
  call.callee.type === 'MemberExpression' &&
  !call.callee.computed &&
  call.callee.property.type === 'Identifier'
    ? call.callee.property.name
    : undefined;

/** A name in capitals is a table the source text fixes, not a list a user program grows. */
const isConstantTable = (name) => /^[A-Z][A-Z0-9_]*$/.test(name);

export function variableOf(identifier, scope) {
  for (let at = scope; at; at = at.upper) {
    const variable = at.set.get(identifier.name);
    if (variable) return variable;
  }
  return undefined;
}

/** A literal, an entry of a constant table, or a constant made from either has a length the source fixes. */
export function hasFixedLength(target, scope) {
  const bare = unwrapped(target);
  if (bare.type === 'ArrayExpression')
    return bare.elements.every((element) => element?.type !== 'SpreadElement');
  if (bare.type === 'Literal' || bare.type === 'TemplateLiteral') return true;
  if (bare.type === 'LogicalExpression')
    return hasFixedLength(bare.left, scope) && hasFixedLength(bare.right, scope);
  if (bare.type === 'MemberExpression') return hasFixedLength(bare.object, scope);
  if (bare.type === 'NewExpression')
    return bare.arguments.every((argument) => hasFixedLength(argument, scope));
  if (bare.type === 'CallExpression')
    return LENGTH_KEEPING_CALLS.has(methodNameOf(bare)) && hasFixedLength(bare.callee.object, scope);
  if (bare.type !== 'Identifier') return false;
  if (isConstantTable(bare.name)) return true;
  const definition = variableOf(bare, scope)?.defs[0];
  return (
    definition?.type === 'Variable' &&
    definition.parent.kind === 'const' &&
    !!definition.node.init &&
    hasFixedLength(definition.node.init, scope)
  );
}

/** A number the source fixes: a literal, a `const` of one, or an import named in capitals. */
function isFixedNumber(bound, scope) {
  if (bound.type === 'Literal') return typeof bound.value === 'number';
  if (bound.type !== 'Identifier') return false;
  const definition = variableOf(bound, scope)?.defs[0];
  if (definition?.type === 'ImportBinding') return isConstantTable(bound.name);
  return (
    definition?.type === 'Variable' &&
    definition.parent.kind === 'const' &&
    !!definition.node.init &&
    isFixedNumber(unwrapped(definition.node.init), scope)
  );
}

/** A counted loop to a constant runs a fixed number of passes, as in `round < MAX_ROUNDS`. */
function countsToConstant(test, scope) {
  if (test?.type !== 'BinaryExpression' || !['<', '<='].includes(test.operator)) return false;
  return isFixedNumber(unwrapped(test.right), scope);
}

/** A for-of over a fixed list runs a fixed number of passes, so a scan inside it stays linear. */
function passesOverUserList(loop, scope) {
  if (loop.type === 'ForStatement') return !countsToConstant(loop.test, scope);
  return loop.type !== 'ForOfStatement' || !hasFixedLength(loop.right, scope);
}

const isPerElementCallback = (fn) =>
  fn.parent?.type === 'CallExpression' &&
  fn.parent.arguments.includes(fn) &&
  PER_ELEMENT_CALLBACKS.has(methodNameOf(fn.parent));

const isTreeVisitorCallback = (fn) =>
  fn.parent?.type === 'CallExpression' &&
  fn.parent.arguments.includes(fn) &&
  fn.parent.callee.type === 'Identifier' &&
  TREE_VISITORS.has(fn.parent.callee.name);

/** The loop or per-element call that runs the node once per pass over a user list, past fixed repeats. */
export function enclosingRepeat(node, scope) {
  let child = node;
  for (let parent = node.parent; parent; child = parent, parent = parent.parent) {
    const runsEachPass = child !== parent.init && child !== parent.right;
    if (LOOPS.has(parent.type) && runsEachPass && passesOverUserList(parent, scope)) return parent;
    if (!isFunction(parent)) continue;
    if (isTreeVisitorCallback(parent)) return parent.parent;
    if (!isPerElementCallback(parent)) return undefined;
    if (!hasFixedLength(parent.parent.callee.object, scope)) return parent.parent;
  }
  return undefined;
}

/** The names an expression reads, leaving out property keys and the functions it calls by name. */
function namesRead(target, found = []) {
  if (!target || typeof target.type !== 'string') return found;
  if (TYPE_WRAPPERS.has(target.type)) return namesRead(target.expression, found);
  if (target.type === 'Identifier' || target.type === 'ThisExpression') found.push(target);
  else if (target.type === 'MemberExpression') {
    namesRead(target.object, found);
    if (target.computed) namesRead(target.property, found);
  } else if (target.type === 'CallExpression') {
    if (target.callee.type !== 'Identifier') namesRead(target.callee, found);
    for (const argument of target.arguments) namesRead(argument, found);
  } else {
    for (const key of ['expression', 'left', 'right', 'argument', 'object']) namesRead(target[key], found);
  }
  return found;
}

const declaredIds = (declaration) =>
  declaration?.type === 'VariableDeclaration' ? declaration.declarations.map(({ id }) => id) : [];

const wholeNames = (ids) => ids.filter((id) => id?.type === 'Identifier');

/** Each part of an `entries()` pair, an index or key and its value, differs each pass as the pair does. */
const pairParts = (ids) => ids.flatMap((id) => (id.type === 'ArrayPattern' ? id.elements : [id]));

/** The names the repeat binds whole in its head: a loop's binding or counter, or a callback's parameters. */
function headBindings(repeat) {
  if (repeat.type === 'ForOfStatement' || repeat.type === 'ForInStatement') {
    const ids = declaredIds(repeat.left);
    return wholeNames(methodNameOf(unwrapped(repeat.right)) === 'entries' ? pairParts(ids) : ids);
  }
  if (repeat.type === 'ForStatement') return wholeNames(declaredIds(repeat.init));
  if (repeat.type === 'CallExpression')
    return wholeNames(repeat.arguments.filter(isFunction).flatMap((callback) => callback.params));
  return [];
}

/** A key the head binds whole differs each pass. A part of it, as `item.kind`, can repeat across passes. */
function isPassKey(key, repeat, scope) {
  const bare = unwrapped(key);
  if (bare.type !== 'Identifier') return false;
  const definition = variableOf(bare, scope)?.defs[0];
  return !!definition && headBindings(repeat).includes(definition.name);
}

/** A name set each pass, a function, an import or a global is no list from outside. */
function isPassLocal(name, repeat, scope) {
  if (name.type === 'ThisExpression') return false;
  const definition = variableOf(name, scope)?.defs[0];
  if (!definition || definition.type === 'FunctionName' || definition.type === 'ImportBinding') return true;
  return isDeclaredOrWrittenIn(name, repeat, scope);
}

/** A name the repeat declares or assigns anywhere in its body holds a pass value, not an outer list. */
function isDeclaredOrWrittenIn(name, repeat, scope) {
  const variable = variableOf(name, scope);
  if (isWithin(variable.defs[0].name, repeat)) return true;
  return variable.references.some(
    (reference) => reference.isWrite() && isWithin(reference.identifier, repeat)
  );
}

export const readsPassLocal = (target, repeat, scope) =>
  namesRead(target).some((name) => isPassLocal(name, repeat, scope));

/** An entry a pass looks up by its own key, as `lists[index]` or `lists.get(name)`, is that pass's list. */
function isKeyedByPass(target, repeat, scope) {
  const bare = unwrapped(target);
  if (bare.type === 'MemberExpression' && bare.computed)
    return isPassKey(bare.property, repeat, scope) || isKeyedByPass(bare.object, repeat, scope);
  if (methodNameOf(bare) !== 'get') return false;
  const { object } = bare.callee;
  return (
    bare.arguments.some((argument) => isPassKey(argument, repeat, scope)) ||
    isKeyedByPass(object, repeat, scope)
  );
}

export function readsOuterList(target, repeat, scope) {
  const bare = unwrapped(target);
  if (isKeyedByPass(bare, repeat, scope)) return false;
  if (bare.type === 'LogicalExpression')
    return readsOuterList(bare.left, repeat, scope) || readsOuterList(bare.right, repeat, scope);
  return namesRead(bare).some((name) => !isPassLocal(name, repeat, scope) && !hasFixedLength(name, scope));
}
