import { isFunction, variableOf } from '../eslintAst.mjs';
import {
  LIST_SCANS,
  enclosingRepeat,
  hasFixedLength,
  methodNameOf,
  readsOuterList,
  readsMovedPosition,
} from './repeats.mjs';

/** The scans that take a value and a start position, so a loop can walk a text once across its passes. */
const VALUE_SCANS = new Set(['indexOf', 'lastIndexOf', 'includes']);

/** A scan that starts where the last pass stopped walks its text once across every pass. */
function resumesScan(call, repeat, scope) {
  const start = call.arguments[1];
  if (!start || !VALUE_SCANS.has(methodNameOf(call))) return false;
  return readsMovedPosition(start, repeat, scope);
}

/** A scan given a global, as `Boolean` or `Number.isNaN`, takes a callback. `undefined` is a value. */
const isGlobalName = (node, scope) =>
  node.type === 'Identifier' && node.name !== 'undefined' && !variableOf(node, scope)?.defs.length;

/** A `find` given a value, not a callback, is a lookup of some other type, such as a scope chain. */
function takesScanArgument(call, method, scope) {
  if (VALUE_SCANS.has(method)) return true;
  const [argument] = call.arguments;
  if (!argument) return false;
  if (isFunction(argument)) return true;
  if (argument.type === 'MemberExpression') return isGlobalName(argument.object, scope);
  if (argument.type !== 'Identifier') return false;
  if (isGlobalName(argument, scope)) return true;
  const definition = variableOf(argument, scope)?.defs[0];
  if (!definition) return false;
  if (definition.type === 'FunctionName' || definition.type === 'ImportBinding') return true;
  return definition.type === 'Variable' && !!definition.node.init && isFunction(definition.node.init);
}

export const nestedScanRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow a scan of an outer list inside a loop or a per-element callback',
    },
    messages: {
      nestedScan:
        '`{{method}}` scans a list from outside the loop once per pass, so the cost is the product of two ' +
        'lengths a scene or a shader sets. Index the list once before the loop in a Map or a Set, hoist the scan ' +
        'out of the loop, or add `// eslint-disable-next-line work/no-nested-scan -- <the bound on the length>`.',
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const method = methodNameOf(node);
        if (!LIST_SCANS.has(method)) return;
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
