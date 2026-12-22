import { isFunction, variableOf } from '../eslintAst.mjs';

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
  'toSorted',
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

export const unwrapped = (node) => (TYPE_WRAPPERS.has(node.type) ? unwrapped(node.expression) : node);

const isWithin = (node, outer) => node.range[0] >= outer.range[0] && node.range[1] <= outer.range[1];

export const methodNameOf = (call) =>
  call.type === 'CallExpression' &&
  call.callee.type === 'MemberExpression' &&
  !call.callee.computed &&
  call.callee.property.type === 'Identifier'
    ? call.callee.property.name
    : undefined;

/** `Array.from(list, callback)`, or a typed array's `from`, runs its callback once per element. */
const isArrayFrom = (call) =>
  methodNameOf(call) === 'from' &&
  call.callee.object.type === 'Identifier' &&
  /Array$/.test(call.callee.object.name);

/** Whether a call runs the callback it takes once per element of a list. */
export const callsPerElement = (call) => PER_ELEMENT_CALLBACKS.has(methodNameOf(call)) || isArrayFrom(call);

/** The list a per-element call walks: its first argument for `Array.from`, else what it is called on. */
export const walkedListOf = (call) => (isArrayFrom(call) ? call.arguments[0] : call.callee.object);

/** A name in capitals is a table the source text fixes, not a list a user program grows. */
const isConstantTable = (name) => /^[A-Z][A-Z0-9_]*$/.test(name);

/** The calls that add entries to a list, a map or a set. */
const GROWING_CALLS = new Set(['push', 'unshift', 'splice', 'set', 'add']);

/** `new Uint32Array(4)` keeps its length for life, so its `set` writes and grows nothing. */
const isTypedArray = (init) => init.type === 'NewExpression' && /^\w+Array$/.test(init.callee.name ?? '');

/** A call such as `seen.push(x)` on the list. */
const isGrowingCall = (identifier) => {
  const member = identifier.parent;
  return (
    member.type === 'MemberExpression' &&
    member.object === identifier &&
    member.parent.type === 'CallExpression' &&
    member.parent.callee === member &&
    GROWING_CALLS.has(methodNameOf(member.parent))
  );
};

/** A write through an index, as `seen[count++] = x`, the idiom the frame garbage rules ask for. */
const isIndexWrite = (identifier) => {
  const member = identifier.parent;
  return (
    member.type === 'MemberExpression' &&
    member.computed &&
    member.object === identifier &&
    member.parent.type === 'AssignmentExpression' &&
    member.parent.left === member
  );
};

const isLengthWrite = (identifier) => {
  const member = identifier.parent;
  return (
    member.type === 'MemberExpression' &&
    !member.computed &&
    member.object === identifier &&
    member.property.name === 'length' &&
    member.parent.type === 'AssignmentExpression' &&
    member.parent.left === member
  );
};

/** `truncate(list, length)`, which sets the length of a list a frame refills. */
const isTruncated = (identifier) =>
  identifier.parent.type === 'CallExpression' &&
  identifier.parent.callee.type === 'Identifier' &&
  identifier.parent.callee.name === 'truncate' &&
  identifier.parent.arguments[0] === identifier;

/** A list a call grows, as `seen.push(x)` grows `const seen = []`, has no fixed length. */
function isGrown(variable) {
  const init = unwrapped(variable?.defs[0]?.node.init ?? {});
  if (isTypedArray(init)) return false;
  // An index write to any other object, as a record or a parameter, may set a key and grow no list.
  const isArray =
    init.type === 'ArrayExpression' || (init.type === 'NewExpression' && init.callee.name === 'Array');
  return !!variable?.references.some(
    ({ identifier }) =>
      isGrowingCall(identifier) ||
      isTruncated(identifier) ||
      (isArray && (isIndexWrite(identifier) || isLengthWrite(identifier)))
  );
}

/** A list whose every entry has a length the source fixes, so `list[0]` or `list[0].name` does too. */
function hasFixedElements(list, scope) {
  const bare = unwrapped(list);
  if (bare.type === 'ArrayExpression')
    return bare.elements.every((element) => !!element && hasFixedLength(element, scope));
  if (bare.type === 'MemberExpression') return hasFixedElements(bare.object, scope);
  if (bare.type === 'NewExpression') return hasFixedLength(bare, scope);
  if (bare.type !== 'Identifier') return false;
  const variable = variableOf(bare, scope);
  if (isGrown(variable)) return false;
  if (isConstantTable(bare.name)) return true;
  const definition = variable?.defs[0];
  return (
    definition?.type === 'Variable' &&
    definition.parent.kind === 'const' &&
    !!definition.node.init &&
    hasFixedElements(definition.node.init, scope)
  );
}

/** A literal, an entry of a constant table, or a constant made from either has a length the source fixes. */
export function hasFixedLength(target, scope) {
  const bare = unwrapped(target);
  if (bare.type === 'ArrayExpression')
    return bare.elements.every((element) => element?.type !== 'SpreadElement');
  if (bare.type === 'Literal') return true;
  if (bare.type === 'ObjectExpression') return hasFixedLengthKey(bare, scope);
  if (bare.type === 'TemplateLiteral') return bare.expressions.length === 0;
  if (bare.type === 'LogicalExpression')
    return hasFixedLength(bare.left, scope) && hasFixedLength(bare.right, scope);
  if (bare.type === 'MemberExpression') return hasFixedElements(bare.object, scope);
  if (bare.type === 'NewExpression')
    return bare.arguments.every((argument) => hasFixedLength(argument, scope));
  if (bare.type === 'CallExpression')
    return LENGTH_KEEPING_CALLS.has(methodNameOf(bare)) && hasFixedLength(bare.callee.object, scope);
  if (bare.type !== 'Identifier') return false;
  const variable = variableOf(bare, scope);
  if (isGrown(variable)) return false;
  if (isConstantTable(bare.name)) return true;
  const definition = variable?.defs[0];
  return (
    definition?.type === 'Variable' &&
    definition.parent.kind === 'const' &&
    !!definition.node.init &&
    hasFixedLength(definition.node.init, scope)
  );
}

/** The number the source fixes, or undefined. An import in capitals has an unknown size, read as Infinity. */
function fixedNumberOf(node, scope) {
  if (node.type === 'Literal') return typeof node.value === 'number' ? node.value : undefined;
  if (node.type === 'UnaryExpression' && node.operator === '-') {
    const negated = fixedNumberOf(unwrapped(node.argument), scope);
    return negated === undefined ? undefined : -negated;
  }
  if (node.type !== 'Identifier') return undefined;
  const definition = variableOf(node, scope)?.defs[0];
  if (definition?.type === 'ImportBinding') return isConstantTable(node.name) ? Infinity : undefined;
  const isConst = definition?.type === 'Variable' && definition.parent.kind === 'const';
  return isConst && definition.node.init ? fixedNumberOf(unwrapped(definition.node.init), scope) : undefined;
}

const isFixedNumber = (node, scope) => fixedNumberOf(node, scope) !== undefined;

/** The count in the `{ length: 4 }` that `Array.from` takes. */
export const lengthKeyOf = (object) =>
  object.properties.find(({ key }) => key?.name === 'length' || key?.value === 'length')?.value;

function hasFixedLengthKey(object, scope) {
  const count = lengthKeyOf(object);
  return !!count && isFixedNumber(unwrapped(count), scope);
}

/** The steps that move a counter towards the bound of each test, as `i--` does for `i >= 0`. */
const STEPS_UP = new Set(['++', '+=']);
const STEPS_DOWN = new Set(['--', '-=']);
const STEPS_TOWARDS_BOUND = { '<': STEPS_UP, '<=': STEPS_UP, '>': STEPS_DOWN, '>=': STEPS_DOWN };

/** A step of a fixed size with an operator of `steps`. `i += -1` moves away from the bound of `i < 4`. */
function stepsByFixedAmount(update, steps, scope) {
  if (!steps.has(update?.operator)) return false;
  if (update.type === 'UpdateExpression') return true;
  return fixedNumberOf(unwrapped(update.right), scope) > 0;
}

/** The number each counter of a `for` head starts at must be fixed too, or the user sets the pass count. */
function startsAtFixedNumber(init, scope) {
  const starts =
    init?.type === 'VariableDeclaration'
      ? init.declarations.map((declarator) => declarator.init)
      : [init?.right];
  return starts.length > 0 && starts.every((start) => !!start && isFixedNumber(unwrapped(start), scope));
}

/** A counted loop from a fixed number to a constant by a fixed step, as in `round < MAX_ROUNDS`. */
function countsToConstant(loop, scope) {
  const { test } = loop;
  const steps = test?.type === 'BinaryExpression' ? STEPS_TOWARDS_BOUND[test.operator] : undefined;
  return (
    !!steps &&
    isFixedNumber(unwrapped(test.right), scope) &&
    startsAtFixedNumber(loop.init, scope) &&
    stepsByFixedAmount(loop.update, steps, scope)
  );
}

/** A for-of over a fixed list runs a fixed number of passes, so a scan inside it stays linear. */
function passesOverUserList(loop, scope) {
  if (loop.type === 'ForStatement') return !countsToConstant(loop, scope);
  return loop.type !== 'ForOfStatement' || !hasFixedLength(loop.right, scope);
}

const isPerElementCallback = (fn) =>
  fn.parent?.type === 'CallExpression' && fn.parent.arguments.includes(fn) && callsPerElement(fn.parent);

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
    if (!hasFixedLength(walkedListOf(parent.parent), scope)) return parent.parent;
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
    for (const key of ['expression', 'left', 'right', 'argument', 'object', 'consequent', 'alternate'])
      namesRead(target[key], found);
    for (const part of builtFrom(target)) namesRead(part, found);
  }
  return found;
}

/** The parts that set the length of a value built in place, as `list` in `[...list]` or `new Set(list)`. */
function builtFrom(target) {
  if (target.type === 'ArrayExpression')
    return target.elements.filter((element) => element?.type === 'SpreadElement');
  if (target.type === 'NewExpression') return target.arguments;
  if (target.type === 'TemplateLiteral') return target.expressions;
  if (target.type === 'ObjectExpression') return [lengthKeyOf(target)];
  return [];
}

const declaredIds = (declaration) =>
  declaration?.type === 'VariableDeclaration' ? declaration.declarations.map(({ id }) => id) : [];

const asName = (node) => (node?.type === 'Identifier' ? [node] : []);

/** The counters a `for` update steps, as `i` in `i++` or `i += 2`. */
function countersOf(loop) {
  const target = loop.update?.type === 'UpdateExpression' ? loop.update.argument : loop.update?.left;
  return declaredIds(loop.init).filter((id) => id.type === 'Identifier' && id.name === target?.name);
}

/** The key of each pass of a for-of: `.keys()` binds it whole, and `.entries()` puts it first in a pair. */
function iteratedKeysOf(loop) {
  const method = methodNameOf(unwrapped(loop.right));
  const ids = declaredIds(loop.left);
  if (method === 'keys') return ids.flatMap(asName);
  if (method === 'entries')
    return ids.flatMap((id) => asName(id.type === 'ArrayPattern' ? id.elements[0] : undefined));
  return [];
}

/** Where a callback takes the index of its element: third for `reduce`, second for the other calls. */
const INDEX_PARAMETER = { reduce: 2, reduceRight: 2, sort: -1, toSorted: -1 };

/** A tree visitor callback takes no index. Its second parameter, as `mapScoped`'s hidden names, is shared. */
function indexParametersOf(call) {
  if (!callsPerElement(call)) return [];
  const position = INDEX_PARAMETER[methodNameOf(call)] ?? 1;
  return call.arguments.filter(isFunction).flatMap((callback) => asName(callback.params[position]));
}

/** The names that differ every pass: a counter, key or index. A list may hold one element many times. */
function distinctKeysOf(repeat) {
  if (repeat.type === 'ForStatement') return countersOf(repeat);
  if (repeat.type === 'ForInStatement') return declaredIds(repeat.left).flatMap(asName);
  if (repeat.type === 'ForOfStatement') return iteratedKeysOf(repeat);
  if (repeat.type === 'CallExpression') return indexParametersOf(repeat);
  return [];
}

function isPassKey(key, repeat, scope) {
  const bare = unwrapped(key);
  if (bare.type !== 'Identifier') return false;
  const definition = variableOf(bare, scope)?.defs[0];
  return !!definition && distinctKeysOf(repeat).includes(definition.name);
}

/** A name set each pass, a function or a global is no list from outside. An imported list is one. */
function isPassLocal(name, repeat, scope) {
  if (name.type === 'ThisExpression') return false;
  const definition = variableOf(name, scope)?.defs[0];
  if (!definition || definition.type === 'FunctionName') return true;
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

/** A position a pass moves to a place it computes. A declared start moves only as the one it reads does. */
function isMovedByPass(variable, repeat, scope, seen) {
  if (!variable || seen.has(variable)) return false;
  const read = new Set([...seen, variable]);
  return variable.references.some(
    (reference) =>
      reference.isWrite() &&
      !!reference.writeExpr &&
      isWithin(reference.identifier, repeat) &&
      !isFixedNumber(unwrapped(reference.writeExpr), scope) &&
      (!reference.init || readsMovedPosition(reference.writeExpr, repeat, scope, read))
  );
}

/** A start a pass takes from where it stopped. `seen` ends a walk over two `var`s that read each other. */
export const readsMovedPosition = (target, repeat, scope, seen = new Set()) =>
  namesRead(target).some(
    (name) => name.type === 'Identifier' && isMovedByPass(variableOf(name, scope), repeat, scope, seen)
  );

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
  // An entry read, as `sources[0]`, is fixed only when every entry of its list is.
  const isFixed = (name) =>
    hasFixedLength(name, scope) && (bare.type !== 'MemberExpression' || hasFixedElements(name, scope));
  return namesRead(bare).some((name) => !isPassLocal(name, repeat, scope) && !isFixed(name));
}
