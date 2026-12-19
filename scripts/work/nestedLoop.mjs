import {
  LIST_SCANS,
  PER_ELEMENT_CALLBACKS,
  enclosingRepeat,
  isFunction,
  methodNameOf,
  readsOuterList,
  variableOf,
} from './repeats.mjs';

/** The calls that charge the compile work budget, such as `spendCompileWork` and `spendLinesOf`. */
const SPEND_NAME = /^spend[A-Z]/;

const calleeNameOf = (call) => (call.callee.type === 'Identifier' ? call.callee.name : methodNameOf(call));

/** The lists a counted loop walks: each `list.length` its bound reads, through calls and constants. */
function listsCounted(node, scope, found = []) {
  if (!node || typeof node.type !== 'string') return found;
  if (node.type === 'MemberExpression' && !node.computed && node.property.name === 'length')
    found.push(node.object);
  if (node.type === 'Identifier') listsCounted(constantValueOf(node, scope), scope, found);
  for (const key of ['left', 'right', 'argument', 'expression', 'init', 'declarations'])
    for (const child of [node[key]].flat()) listsCounted(child, scope, found);
  if (node.type === 'CallExpression')
    for (const argument of node.arguments) listsCounted(argument, scope, found);
  return found;
}

/** The value a `const` holds, so `const total = list.length` counts as the length it reads. */
function constantValueOf(identifier, scope) {
  const definition = variableOf(identifier, scope)?.defs[0];
  return definition?.type === 'Variable' && definition.parent.kind === 'const'
    ? definition.node.init
    : undefined;
}

/** The lists that set a loop's pass count. A counted loop to a number walks a shape, such as a matrix. */
function lengthsOf(loop, scope) {
  if (loop.type === 'ForOfStatement' || loop.type === 'ForInStatement') return [loop.right];
  if (loop.type === 'CallExpression') return [loop.callee.object];
  if (loop.type === 'ForStatement') return listsCounted(loop.init, scope, listsCounted(loop.test, scope));
  return listsCounted(loop.test, scope);
}

/** A per-element call that is not a scan, which `work/no-nested-scan` covers. */
const isPerElementWalk = (call) => {
  const method = methodNameOf(call);
  return PER_ELEMENT_CALLBACKS.has(method) && !LIST_SCANS.has(method) && call.arguments.some(isFunction);
};

function spendsWork(node, visitorKeys) {
  if (!node) return false;
  if (node.type === 'CallExpression' && SPEND_NAME.test(calleeNameOf(node) ?? '')) return true;
  for (const key of visitorKeys[node.type] ?? []) {
    const child = node[key];
    const children = Array.isArray(child) ? child : [child];
    for (const each of children) if (spendsWork(each, visitorKeys)) return true;
  }
  return false;
}

export const nestedLoopRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Require a loop over an outer list, inside a loop over user input, to spend compile work',
    },
    messages: {
      nestedLoop:
        'This loop runs once per pass of the loop around it over a list from outside, so the cost is the ' +
        'product of two lengths a shader sets. Call `spendCompileWork` in its body, index the list once ' +
        'before the outer loop, or add `// eslint-disable-next-line work/nested-loop-spends-work -- <the bound>`.',
    },
    schema: [],
  },
  create(context) {
    function check(loop) {
      const scope = context.sourceCode.getScope(loop);
      const repeat = enclosingRepeat(loop, scope);
      if (!repeat) return;
      const isProduct = lengthsOf(loop, scope).some((length) => readsOuterList(length, repeat, scope));
      if (!isProduct || spendsWork(loop, context.sourceCode.visitorKeys)) return;
      context.report({ node: loop, messageId: 'nestedLoop' });
    }
    return {
      'ForStatement, ForOfStatement, ForInStatement, WhileStatement, DoWhileStatement': check,
      CallExpression(node) {
        if (isPerElementWalk(node)) check(node);
      },
    };
  },
};
