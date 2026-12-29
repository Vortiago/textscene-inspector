import { isFunction, unwrapped, variableOf } from '../eslintAst.mjs';
import {
  LIST_SCANS,
  callsPerElement,
  enclosingRepeat,
  lengthKeyOf,
  methodNameOf,
  readsOuterList,
  walkedListOf,
} from './repeats.mjs';

/** The calls that charge a work budget. `spendSteps` charges a compute dispatch, not one of these. */
const WORK_SPENDS = new Set(['spendCompileWork', 'spendLinesOf', 'spendGeometryWork']);

const calleeNameOf = (call) => (call.callee.type === 'Identifier' ? call.callee.name : methodNameOf(call));

/** The lists a counted loop walks: each `list.length` its bound reads, through calls and constants. */
function listsCounted(node, scope, found = []) {
  if (!node || typeof node.type !== 'string') return found;
  if (node.type === 'MemberExpression' && !node.computed && node.property.name === 'length')
    found.push(node.object);
  if (node.type === 'Identifier') listsCounted(constantValueOf(node, scope), scope, found);
  const keys = ['left', 'right', 'argument', 'expression', 'init', 'declarations', 'consequent', 'alternate'];
  for (const key of keys) for (const child of [node[key]].flat()) listsCounted(child, scope, found);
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
  if (loop.type === 'CallExpression') {
    const walked = unwrapped(walkedListOf(loop));
    return walked.type === 'ObjectExpression' ? listsCounted(lengthKeyOf(walked), scope) : [walked];
  }
  if (loop.type === 'ForStatement') return listsCounted(loop.init, scope, listsCounted(loop.test, scope));
  return listsCounted(loop.test, scope);
}

/** A per-element call that is not a scan, which `work/no-nested-scan` covers. */
const isPerElementWalk = (call) =>
  callsPerElement(call) && !LIST_SCANS.has(methodNameOf(call)) && call.arguments.some(isFunction);

/** A function runs once per element only as the callback of a per-element call; else it may never run. */
const runsPerElement = (fn) =>
  fn.parent?.type === 'CallExpression' && fn.parent.arguments.includes(fn) && callsPerElement(fn.parent);

function spendsWork(node, visitorKeys) {
  if (!node) return false;
  if (node.type === 'CallExpression' && WORK_SPENDS.has(calleeNameOf(node))) return true;
  if (isFunction(node) && !runsPerElement(node)) return false;
  for (const key of visitorKeys[node.type] ?? []) {
    const child = node[key];
    const children = Array.isArray(child) ? child : [child];
    for (const each of children) if (spendsWork(each, visitorKeys)) return true;
  }
  return false;
}

/** The part of a loop that runs each pass: a loop's body, or the callbacks a per-element call runs. */
const passBodiesOf = (loop) =>
  loop.type === 'CallExpression' ? loop.arguments.filter(isFunction) : [loop.body];

export const nestedLoopRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require a loop over an outer list, inside a loop over user input, to spend from a work budget',
    },
    messages: {
      nestedLoop:
        'This loop runs once per pass of the loop around it over a list from outside, so the cost is the ' +
        'product of two lengths a user file sets. Spend it in its body (`spendCompileWork` in a shader, ' +
        '`spendGeometryWork` in a polygon operation), index the list once ' +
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
      const { visitorKeys } = context.sourceCode;
      if (!isProduct || passBodiesOf(loop).some((body) => spendsWork(body, visitorKeys))) return;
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
