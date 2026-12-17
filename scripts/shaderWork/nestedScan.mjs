const SCANS = new Set([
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

/** The scans that take a value and a start position, so a loop can walk a text once across its passes. */
const VALUE_SCANS = new Set(['indexOf', 'lastIndexOf', 'includes']);

const PER_ELEMENT_CALLBACKS = new Set([
  ...SCANS,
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

const isFunction = (node) =>
  node.type === 'ArrowFunctionExpression' ||
  node.type === 'FunctionExpression' ||
  node.type === 'FunctionDeclaration';

const isWithin = (node, outer) => node.range[0] >= outer.range[0] && node.range[1] <= outer.range[1];

const methodNameOf = (call) =>
  call.type === 'CallExpression' &&
  call.callee.type === 'MemberExpression' &&
  !call.callee.computed &&
  call.callee.property.type === 'Identifier'
    ? call.callee.property.name
    : undefined;

/** A name in capitals is a table the source text fixes, not a list a user program grows. */
const isConstantTable = (name) => /^[A-Z][A-Z0-9_]*$/.test(name);

function variableOf(identifier, scope) {
  for (let at = scope; at; at = at.upper) {
    const variable = at.set.get(identifier.name);
    if (variable) return variable;
  }
  return undefined;
}

/** A literal, an entry of a constant table, or a constant made from either has a length the source fixes. */
function hasFixedLength(target, scope) {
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

/** A for-of over a fixed list runs a fixed number of passes, so a scan inside it stays linear. */
const passesOverUserList = (loop, scope) =>
  loop.type !== 'ForOfStatement' || !hasFixedLength(loop.right, scope);

const isPerElementCallback = (fn) =>
  fn.parent?.type === 'CallExpression' &&
  fn.parent.arguments.includes(fn) &&
  PER_ELEMENT_CALLBACKS.has(methodNameOf(fn.parent));

const isTreeVisitorCallback = (fn) =>
  fn.parent?.type === 'CallExpression' &&
  fn.parent.arguments.includes(fn) &&
  fn.parent.callee.type === 'Identifier' &&
  TREE_VISITORS.has(fn.parent.callee.name);

/** The loop or per-element call that runs the node once per pass, if it repeats over a user list. */
function enclosingRepeat(node, scope) {
  let child = node;
  for (let parent = node.parent; parent; child = parent, parent = parent.parent) {
    const runsEachPass = child !== parent.init && child !== parent.right;
    if (LOOPS.has(parent.type) && runsEachPass) return passesOverUserList(parent, scope) ? parent : undefined;
    if (!isFunction(parent)) continue;
    if (isTreeVisitorCallback(parent)) return parent.parent;
    if (!isPerElementCallback(parent)) return undefined;
    return hasFixedLength(parent.parent.callee.object, scope) ? undefined : parent.parent;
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

/** A name the repeat declares or assigns holds a value of this pass, not a list from outside. */
function isPassLocal(name, repeat, scope) {
  if (name.type === 'ThisExpression') return false;
  const variable = variableOf(name, scope);
  const definition = variable?.defs[0];
  if (!definition || definition.type === 'FunctionName' || definition.type === 'ImportBinding') return true;
  if (isWithin(definition.name, repeat)) return true;
  return variable.references.some(
    (reference) => reference.isWrite() && isWithin(reference.identifier, repeat)
  );
}

const readsOuterList = (target, repeat, scope) =>
  namesRead(target).some((name) => !isPassLocal(name, repeat, scope) && !hasFixedLength(name, scope));

/** A scan that starts where the last pass stopped walks its text once across every pass. */
function resumesScan(call, repeat, scope) {
  const start = call.arguments[1];
  if (!start || !VALUE_SCANS.has(methodNameOf(call))) return false;
  return namesRead(start).some((name) => isPassLocal(name, repeat, scope));
}

/** A `find` given a value, not a callback, is a lookup of some other type, such as a scope chain. */
function takesScanArgument(call, method, scope) {
  if (VALUE_SCANS.has(method)) return true;
  const [argument] = call.arguments;
  if (!argument) return false;
  if (isFunction(argument)) return true;
  if (argument.type !== 'Identifier') return false;
  const definition = variableOf(argument, scope)?.defs[0];
  if (!definition) return false;
  if (definition.type === 'FunctionName' || definition.type === 'ImportBinding') return true;
  return definition.type === 'Variable' && !!definition.node.init && isFunction(definition.node.init);
}

const nestedScanRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow a scan of an outer list inside a loop or a per-element callback in shader code',
    },
    messages: {
      nestedScan:
        '`{{method}}` scans a list from outside the loop once per pass, so the cost is the product of two ' +
        'lengths a user program sets. Index the list once before the loop in a Map or a Set, hoist the scan ' +
        'out of the loop, or add `// eslint-disable-next-line work/no-nested-scan -- <the bound on the length>`.',
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const method = methodNameOf(node);
        if (!SCANS.has(method)) return;
        const scope = context.sourceCode.getScope(node);
        if (!takesScanArgument(node, method, scope)) return;
        const target = node.callee.object;
        if (hasFixedLength(target, scope)) return;
        const repeat = enclosingRepeat(node, scope);
        if (!repeat || !readsOuterList(target, repeat, scope) || resumesScan(node, repeat, scope)) return;
        context.report({ node, messageId: 'nestedScan', data: { method } });
      },
    };
  },
};

export const shaderWorkPlugin = { rules: { 'no-nested-scan': nestedScanRule } };
