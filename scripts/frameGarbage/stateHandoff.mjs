import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  FRAME_HOOK_SITES,
  findVariable,
  functionOf,
  isFunction,
  perFrameFunctions,
  rootCollector,
} from './frameGarbage.mjs';

/** React hooks whose second element sets state, so a call schedules a render a frame later. */
const STATE_HOOKS = new Set(['useState', 'useReducer']);

/** React's own hooks: a callback given to one runs inside React's render or commit, never in a frame. */
const REACT_HOOKS = new Set([
  'useCallback',
  'useMemo',
  'useEffect',
  'useLayoutEffect',
  'useInsertionEffect',
  'useImperativeHandle',
  'useSyncExternalStore',
  'useTransition',
  'startTransition',
]);

/**
 * Calls whose callback runs on a timer, a promise or a DOM event, never inside a frame, and
 * `flushSync`, whose render React finishes before the call returns.
 */
const OUTSIDE_FRAME_CALLS = new Set([
  'flushSync',
  'setTimeout',
  'setInterval',
  'then',
  'catch',
  'finally',
  'addEventListener',
]);

const calleeName = (callee) => {
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type === 'MemberExpression' && callee.property.type === 'Identifier')
    return callee.property.name;
  return null;
};

/** The setter a `const [value, set] = useState(…)` declares, or null. */
function setterOf(declarator) {
  const { id, init } = declarator;
  if (id.type !== 'ArrayPattern' || init?.type !== 'CallExpression') return null;
  if (!STATE_HOOKS.has(calleeName(init.callee))) return null;
  const setter = id.elements[1];
  return setter?.type === 'Identifier' ? setter : null;
}

const enclosingFunction = (node) => {
  let at = node.parent;
  while (at && !isFunction(at)) at = at.parent;
  return at;
};

/** True when `fn` does nothing but make `call`, so it stands for the setter it wraps. */
function isOnlyCall(fn, call) {
  if (fn.body === call) return true;
  const [only, ...rest] = fn.body.body ?? [];
  return rest.length === 0 && only?.type === 'ExpressionStatement' && only.expression === call;
}

/** True when `node` passes `value` to code that may run it in a frame: not React, a timer, a promise or a DOM event. */
function isCallOutsideReact(node, value) {
  if (node.type !== 'CallExpression' || !node.arguments.includes(value)) return false;
  const name = calleeName(node.callee);
  return !REACT_HOOKS.has(name) && !OUTSIDE_FRAME_CALLS.has(name);
}

/** The declarator an object is kept in, straight or as what a `useMemo` callback returns, or null. */
function keptIn(object) {
  let value = object;
  if (object.parent.type === 'ReturnStatement') value = enclosingFunction(object);
  else if (object.parent.type === 'ArrowFunctionExpression') value = object.parent;
  if (value !== object) {
    const memo = value.parent;
    if (memo.type !== 'CallExpression' || calleeName(memo.callee) !== 'useMemo') return null;
    value = memo;
  }
  return value.parent.type === 'VariableDeclarator' && value.parent.id.type === 'Identifier'
    ? value.parent
    : null;
}

/** True when `object`, or the variable that keeps it, is passed to a call outside React. */
function isObjectHandedOn(object, scopeManager) {
  if (isCallOutsideReact(object.parent, object)) return true;
  const declarator = keptIn(object);
  if (!declarator) return false;
  const [variable] = scopeManager.getDeclaredVariables(declarator);
  return variable.references.some(({ identifier }) => isCallOutsideReact(identifier.parent, identifier));
}

/**
 * True when `node` is passed to a call outside React, or kept on an object that is. A JSX prop or a
 * context value stays: React, not a frame, reads it.
 */
function isHandedOn(node, scopeManager) {
  const { parent } = node;
  if (parent.type === 'Property' && parent.value === node)
    return isObjectHandedOn(parent.parent, scopeManager);
  return isCallOutsideReact(parent, node);
}

/**
 * Reports each React state setter a per-frame function calls, and each setter handed to code that
 * may call it in a frame: the render it schedules draws the frame after (#2426). A JSX prop stays.
 */
const noFrameHandoff = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Render data a frame computes reaches its draw in that frame, not through React state.',
    },
    messages: {
      setInFrame:
        '{{setter}} schedules a React render, so the frame draws with the old value and the next one with the new. Write the value to a ref or object the draw reads, or set it inside flushSync.',
      handedOn:
        '{{setter}} is handed to code that may call it in a frame, and the render it schedules lands a frame late. Hand over a function that writes a ref or object the draw reads, or sets it inside flushSync.',
    },
    schema: [],
  },
  create(context) {
    const { sourceCode } = context;
    const collector = rootCollector(sourceCode);
    const setterCalls = [];
    const wrappers = [];
    /** The functions given to `flushSync`: a setter they call renders before the frame draws. */
    const flushed = new Set();
    const isSetInFrame = (call, perFrame) => {
      for (let fn = enclosingFunction(call); fn; fn = enclosingFunction(fn)) {
        if (flushed.has(fn)) return false;
        if (perFrame.has(fn)) return true;
      }
      return false;
    };
    const reportHandOn = (node, setter) => context.report({ node, messageId: 'handedOn', data: { setter } });
    const visitSetter = (declarator, setter) => {
      const variable = sourceCode.scopeManager
        .getDeclaredVariables(declarator)
        .find((declared) => declared.name === setter.name);
      for (const { identifier } of variable?.references ?? []) {
        const { parent } = identifier;
        if (parent.type === 'CallExpression' && parent.callee === identifier) {
          setterCalls.push(parent);
          const wrapper = enclosingFunction(parent);
          if (wrapper && isOnlyCall(wrapper, parent) && isHandedOn(wrapper, sourceCode.scopeManager))
            wrappers.push({ wrapper, setter, call: parent });
        } else if (isHandedOn(identifier, sourceCode.scopeManager)) reportHandOn(identifier, setter.name);
      }
    };
    return {
      'FunctionDeclaration, FunctionExpression, ArrowFunctionExpression': (fn) => collector.visitFunction(fn),
      [FRAME_HOOK_SITES]: collector.visitHookSite,
      CallExpression(call) {
        const [callback] = call.arguments;
        if (calleeName(call.callee) !== 'flushSync' || !callback) return;
        if (isFunction(callback)) flushed.add(callback);
        else if (callback.type === 'Identifier') flushed.add(functionOf(findVariable(sourceCode, callback)));
      },
      VariableDeclarator(declarator) {
        const setter = setterOf(declarator);
        if (setter) visitSetter(declarator, setter);
      },
      'Program:exit'() {
        const perFrame = perFrameFunctions(sourceCode, collector.roots);
        for (const call of setterCalls) {
          if (isSetInFrame(call, perFrame)) {
            context.report({ node: call, messageId: 'setInFrame', data: { setter: call.callee.name } });
          }
        }
        for (const { wrapper, setter, call } of wrappers) {
          if (!isSetInFrame(call, perFrame)) reportHandOn(wrapper, setter.name);
        }
      },
    };
  },
};

/** The version is a hash of this file, so ESLint's cache lints again when the rule changes. */
export const stateHandoffPlugin = {
  meta: {
    name: 'state',
    version: createHash('sha256')
      .update(readFileSync(new URL(import.meta.url)))
      .digest('hex')
      .slice(0, 12),
  },
  rules: { 'no-frame-handoff': noFrameHandoff },
};
