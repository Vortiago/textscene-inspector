import { isFunction } from '../eslintAst.mjs';
import { pluginVersion } from '../pluginVersion.mjs';
import { findVariable, nameOf } from './frameGarbage.mjs';

const EFFECTS = new Set(['useEffect', 'useLayoutEffect', 'useInsertionEffect']);
const WRAPPERS = new Set(['ChainExpression', 'TSNonNullExpression', 'TSAsExpression', 'TSTypeAssertion']);

/** The resource can be a field or a narrowed branch of the value a component built in useMemo. */
function fromMemo(source, node, seen = new Set()) {
  if (!node || seen.has(node)) return false;
  seen.add(node);
  const follows = (value) => fromMemo(source, value, seen);
  if (WRAPPERS.has(node.type)) return follows(node.expression);
  switch (node.type) {
    case 'Identifier': {
      const definition = findVariable(source, node)?.defs[0];
      return (
        definition?.type === 'Variable' &&
        definition.parent?.kind === 'const' &&
        follows(definition.node.init)
      );
    }
    case 'CallExpression':
      return nameOf(node.callee) === 'useMemo';
    case 'MemberExpression':
      return follows(node.object);
    case 'ConditionalExpression':
      return follows(node.consequent) || follows(node.alternate);
    case 'LogicalExpression':
      return follows(node.right) || (node.operator !== '&&' && follows(node.left));
    default:
      return false;
  }
}

function enclosingFunction(node) {
  for (let parent = node?.parent; parent; parent = parent.parent) {
    if (isFunction(parent)) return parent;
  }
  return null;
}

/** The effect's return value can be a cleanup function or the dispose method itself. */
function returnedByEffect(node) {
  if (!node) return false;
  let value = node;
  while (
    WRAPPERS.has(value.parent?.type) ||
    value.parent?.type === 'ConditionalExpression' ||
    value.parent?.type === 'LogicalExpression'
  ) {
    if (value.parent.test === value) return false;
    value = value.parent;
  }
  const parent = value.parent;
  const fn = parent?.type === 'ReturnStatement' ? enclosingFunction(parent) : parent;
  if (!isFunction(fn) || (parent === fn && fn.body !== value)) return false;
  const call = fn.parent;
  return call?.type === 'CallExpression' && call.arguments[0] === fn && EFFECTS.has(nameOf(call.callee));
}

const noMemoDispose = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      release:
        'An effect can restart with the same memoised resource. Use useDisposeOnRelease to keep it live across a replay, or create it inside the effect.',
    },
  },
  create(context) {
    const check = (node, value) => {
      if (fromMemo(context.sourceCode, value)) context.report({ node, messageId: 'release' });
    };
    return {
      MemberExpression(node) {
        if (nameOf(node) === 'dispose' && returnedByEffect(node)) check(node, node.object);
      },
      CallExpression(node) {
        const name = nameOf(node.callee);
        if (!/^dispose(?:$|[A-Z])/.test(name) || !returnedByEffect(enclosingFunction(node))) return;
        if (name === 'dispose' && node.callee.type === 'MemberExpression') check(node, node.callee.object);
        else if (node.arguments.length) check(node, node.arguments[0]);
      },
    };
  },
};

export const lifetimePlugin = {
  meta: {
    name: 'lifetime',
    version: pluginVersion(import.meta.url, new URL('frameGarbage.mjs', import.meta.url)),
  },
  rules: { 'no-memo-dispose': noMemoDispose },
};
