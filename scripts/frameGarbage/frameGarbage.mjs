import { isFunction, unwrapped, variableOf } from '../eslintAst.mjs';
import { pluginVersion } from '../pluginVersion.mjs';

const TAG = /@perFrame\b/;
/** Marks a function that a per-frame one calls only on a cache miss, with the reason after the tag. */
const COLD_TAG = /@notPerFrame\b[ \t]*(\S?)/;
/** three calls these on each draw of an object, and react-three-fiber passes them through as props. */
const DRAW_HOOKS = new Set(['onBeforeRender', 'onAfterRender']);
/** A call to one of these takes a function that runs each frame or each draw as its first argument. */
const FRAME_CALLBACK_HOSTS = new Set(['useFrame', 'onFrameUpdate', 'onRenderUpdate', 'onObjectUpdate']);
/** three's renderer calls these methods of a node once a frame, render or object its update types name. */
const NODE_UPDATES = new Set(['update', 'updateBefore', 'updateAfter']);
/** The nodes whose leading comment may tag the function inside them, from the function outward. */
const TAG_HOLDERS = new Set([
  'VariableDeclarator',
  'VariableDeclaration',
  'ExportNamedDeclaration',
  'ExportDefaultDeclaration',
  'MethodDefinition',
  'PropertyDefinition',
  'Property',
]);

/** True when `text` may hold a per-frame root, so a whole-repo walk parses only those modules. */
export const mayHoldRoots = (text) =>
  TAG.test(text) ||
  [...DRAW_HOOKS, ...FRAME_CALLBACK_HOSTS, 'updateType', 'updateBeforeType', 'updateAfterType'].some((name) =>
    text.includes(name)
  );

export const nameOf = (node) => node?.name ?? node?.key?.name ?? node?.property?.name;

/** The doc comment right before `fn` or the declaration that holds it, or null. */
function leadingComment(fn, sourceCode) {
  for (let node = fn; node; node = TAG_HOLDERS.has(node.parent?.type) ? node.parent : null) {
    const comments = sourceCode.getCommentsBefore(node);
    if (comments.length > 0) return comments[comments.length - 1].value;
  }
  return null;
}

export const isTagged = (fn, sourceCode) => TAG.test(leadingComment(fn, sourceCode) ?? '');

export const isColdTagged = (fn, sourceCode) => COLD_TAG.test(leadingComment(fn, sourceCode) ?? '');

/** True when `method` is a three node's update method and its class sets the matching update type. */
function isNodeUpdate(method) {
  const typeName = `${nameOf(method)}Type`;
  if (!NODE_UPDATES.has(nameOf(method)) || method.parent?.type !== 'ClassBody') return false;
  return method.parent.body.some(
    (member) => member.type === 'PropertyDefinition' && nameOf(member) === typeName
  );
}

/** The value a draw hook or a frame callback host is given at `node`, a function or a name, or null. */
function frameHookValue(node) {
  switch (node.type) {
    case 'MethodDefinition':
      return DRAW_HOOKS.has(nameOf(node)) || isNodeUpdate(node) ? node.value : null;
    case 'Property':
      return DRAW_HOOKS.has(nameOf(node)) ? node.value : null;
    case 'AssignmentExpression':
      return DRAW_HOOKS.has(nameOf(node.left)) ? node.right : null;
    case 'JSXAttribute':
      return DRAW_HOOKS.has(node.name.name) ? node.value?.expression : null;
    case 'CallExpression':
      return FRAME_CALLBACK_HOSTS.has(nameOf(node.callee)) ? node.arguments[0] : null;
    default:
      return null;
  }
}

export const FRAME_HOOK_SITES =
  'Property, MethodDefinition, AssignmentExpression, JSXAttribute, CallExpression';

/** The function a declaration's value holds, through React's `useCallback`, or null. */
function functionIn(init) {
  if (init?.type === 'CallExpression' && nameOf(init.callee) === 'useCallback')
    return functionIn(init.arguments[0]);
  return isFunction(init) ? init : null;
}

/** The module's own function a name refers to, or null for an import, a parameter or a non-function. */
export function functionOf(variable) {
  const def = variable?.defs[0];
  if (def?.type === 'FunctionName') return def.node;
  if (def?.type === 'Variable') return functionIn(def.node.init);
  return null;
}

/** Include closures built in the frame, since they run with it. */
function visitReads(fn, scopeManager, read) {
  const visit = (scope) => {
    scope.references.forEach((reference) => reference.resolved && read(reference));
    scope.childScopes.forEach(visit);
  };
  visit(scopeManager.acquire(fn));
}

export function variablesReadBy(fn, scopeManager) {
  const variables = [];
  visitReads(fn, scopeManager, (reference) => variables.push(reference.resolved));
  return variables;
}

function returnedBy(fn) {
  if (!fn?.body || fn.async || fn.generator) return null;
  if (fn.body.type !== 'BlockStatement') return fn.body;
  const last = fn.body.body.at(-1);
  return last?.type === 'ReturnStatement' ? last.argument : null;
}

function constValue(variable) {
  const binding = variable?.defs[0];
  return binding?.type === 'Variable' &&
    binding.parent.kind === 'const' &&
    binding.node.id.type === 'Identifier'
    ? binding.node.init
    : null;
}

// A perObject factory runs once per owner, but the method called on its result runs on every draw.
function cachedMethod({ identifier, resolved }, sourceCode) {
  const parent = identifier.parent;
  const owner = parent.type === 'CallExpression' && parent.callee === identifier ? parent : identifier;
  const member = owner.parent;
  if (member.type !== 'MemberExpression' || member.object !== owner || member.parent.callee !== member)
    return null;
  const key = member.computed ? member.property.value : member.property.name;
  if (typeof key !== 'string') return null;
  const call = owner === identifier ? constValue(resolved) : owner;
  if (call?.type !== 'CallExpression' || call.callee.type !== 'Identifier') return null;
  const factory = constValue(findVariable(sourceCode, call.callee));
  if (factory?.type !== 'CallExpression' || factory.callee.type !== 'Identifier') return null;
  const imported = findVariable(sourceCode, factory.callee)?.defs[0];
  if (
    imported?.type !== 'ImportBinding' ||
    imported.parent.source.value !== '@textscene/utils/perObject' ||
    imported.node.imported?.name !== 'perObject'
  )
    return null;
  const made = returnedBy(functionIn(factory.arguments[0]));
  if (made?.type !== 'NewExpression' || made.callee.type !== 'Identifier') return null;
  const declaring = findVariable(sourceCode, made.callee)?.defs[0]?.node;
  if (declaring?.type !== 'ClassDeclaration') return null;
  const method = declaring.body.body.find(
    (part) => !part.static && (part.computed ? part.key?.value : part.key?.name) === key
  );
  return functionIn(method?.value);
}

/** A frame hook can receive a method of a local object, including one made by a memoised factory. */
function hookFunction(value, sourceCode) {
  if (value?.type === 'Identifier') return functionOf(findVariable(sourceCode, value));
  if (value?.type !== 'MemberExpression') return functionIn(value);
  const key = value.computed ? value.property.value : value.property.name;
  if (typeof key !== 'string') return null;
  let owner = value.object;
  if (owner.type === 'Identifier') {
    owner = constValue(findVariable(sourceCode, owner));
  }
  if (owner?.type === 'CallExpression' && nameOf(owner.callee) === 'useMemo')
    owner = returnedBy(functionIn(owner.arguments[0]));
  if (owner?.type === 'CallExpression' && owner.callee.type === 'Identifier')
    owner = returnedBy(functionOf(findVariable(sourceCode, owner.callee)));
  if (owner?.type !== 'ObjectExpression') return null;
  for (let index = owner.properties.length - 1; index >= 0; index--) {
    const part = owner.properties[index];
    if (part.type === 'SpreadElement' || (part.computed && part.key.type !== 'Literal')) return null;
    if ((part.key.name ?? part.key.value) !== key) continue;
    if (part.kind !== 'init') return null;
    return part.value.type === 'Identifier'
      ? functionOf(findVariable(sourceCode, part.value))
      : functionIn(part.value);
  }
  return null;
}

/** Those tagged `@perFrame` or given to a hook, and every module function they call or hand on. */
export function perFrameFunctions(sourceCode, hookValues, methodCalls) {
  const { scopeManager } = sourceCode;
  const perFrame = new Set();
  const reach = (fn) => {
    if (!fn || perFrame.has(fn) || isColdTagged(fn, sourceCode)) return;
    perFrame.add(fn);
    methodCalls?.get(fn)?.forEach(reach);
    visitReads(fn, scopeManager, (reference) => {
      reach(functionOf(reference.resolved));
      reach(cachedMethod(reference, sourceCode));
    });
  };
  hookValues.forEach((value) => reach(hookFunction(value, sourceCode)));
  return perFrame;
}

export const findVariable = (sourceCode, identifier) =>
  variableOf(identifier, sourceCode.getScope(identifier));

/** Collects the per-frame roots of a module while ESLint or a walk visits its nodes. */
export function rootCollector(sourceCode) {
  const roots = [];
  return {
    roots,
    visitFunction(fn) {
      if (isTagged(fn, sourceCode)) roots.push(fn);
    },
    /** True when `fn` carries `@notPerFrame` with no reason after it. */
    lacksColdReason(fn) {
      return COLD_TAG.exec(leadingComment(fn, sourceCode) ?? '')?.[1] === '';
    },
    visitHookSite(node) {
      const value = frameHookValue(node);
      if (value) roots.push(value);
    },
  };
}

const BOUNDS = new Set(['Box2', 'Box3', 'Sphere', 'Frustum']);
const MATH_VALUES = new Set(['Vector2', 'Vector3', 'Vector4', 'Color', 'Quaternion', 'Euler']);

function threeConstructor(callee, sourceCode) {
  if (callee.type === 'TSQualifiedName') {
    return threeConstructor(
      { type: 'MemberExpression', object: callee.left, property: callee.right },
      sourceCode
    );
  }
  const member = callee.type === 'MemberExpression';
  const local = member ? callee.object : callee;
  if (local.type !== 'Identifier') return null;
  const binding = findVariable(sourceCode, local)?.defs[0];
  if (binding?.type !== 'ImportBinding' || binding.parent.source.value !== 'three') return null;
  if (!member) return binding.node.type === 'ImportSpecifier' ? binding.node.imported.name : null;
  if (binding.node.type !== 'ImportNamespaceSpecifier') return null;
  return callee.computed ? callee.property.value : callee.property.name;
}

function makesBox(node, sourceCode) {
  return node?.type === 'NewExpression' && threeConstructor(node.callee, sourceCode) === 'Box3';
}

// Only follow methods that return the same box. getCenter, for instance, returns a vector.
const RETURNS_BOX = new Set(['copy', 'set', 'expandByScalar', 'expandByPoint', 'union', 'makeEmpty']);

/** Recognise declared boxes, including scratch kept by perObject, without guessing from a name. */
function boxReceiver(node, sourceCode) {
  if (node.type === 'TSNonNullExpression') return boxReceiver(node.expression, sourceCode);
  if (node.type === 'CallExpression') {
    if (node.callee.type === 'MemberExpression' && RETURNS_BOX.has(nameOf(node.callee)))
      return boxReceiver(node.callee.object, sourceCode);
    if (node.callee.type !== 'Identifier') return false;
    const init = findVariable(sourceCode, node.callee)?.defs[0]?.node.init;
    if (init?.type !== 'CallExpression' || init.callee.type !== 'Identifier') return false;
    const factory = findVariable(sourceCode, init.callee)?.defs[0];
    return (
      factory?.parent?.source?.value === '@textscene/utils/perObject' &&
      factory.node.imported?.name === 'perObject' &&
      makesBox(init.arguments[0]?.body, sourceCode)
    );
  }
  if (node.type !== 'Identifier') return makesBox(node, sourceCode);
  const binding = findVariable(sourceCode, node)?.defs[0];
  const type = binding?.name.typeAnnotation?.typeAnnotation;
  if (type?.type === 'TSTypeReference') return threeConstructor(type.typeName, sourceCode) === 'Box3';
  return (
    binding?.type === 'Variable' && binding.parent.kind === 'const' && makesBox(binding.node.init, sourceCode)
  );
}

const useBoxTransform = {
  meta: {
    type: 'problem',
    messages: {
      corners:
        'Box3.applyMatrix4 transforms eight corners per instance. Use transformBox from shaders/pipeline/transformBox.',
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== 'MemberExpression') return;
        if ((callee.computed ? callee.property.value : callee.property.name) !== 'applyMatrix4') return;
        if (boxReceiver(callee.object, context.sourceCode)) context.report({ node, messageId: 'corners' });
      },
    };
  },
};

// These renderer queries fill their argument and return the same vector.
const RENDERER_TARGETS = new Set([
  'getSize',
  'getDrawingBufferSize',
  'getCurrentViewport',
  'getViewport',
  'getScissor',
  'getClearColor',
]);

// These three.js methods return a separate value. Keeping the result cannot keep the receiver.
const MATH_READS = new Set([
  'angle',
  'angleTo',
  'clone',
  'distanceTo',
  'distanceToSquared',
  'dot',
  'equals',
  'getComponent',
  'getHex',
  'getHexString',
  'getHSL',
  'getRGB',
  'getStyle',
  'length',
  'lengthSq',
  'manhattanDistanceTo',
  'manhattanLength',
  'toArray',
  'toJSON',
]);

// These typed array methods return the array or keep its storage in a view or iterator.
const KEEPS_STORAGE = new Set([
  'copyWithin',
  'entries',
  'fill',
  'keys',
  'reverse',
  'sort',
  'subarray',
  'valueOf',
  'values',
]);

function throughConstants(expression, sourceCode) {
  let value = unwrapped(expression);
  if (value.type !== 'Identifier') return value;
  const seen = new Set();
  while (value.type === 'Identifier' && !seen.has(value)) {
    seen.add(value);
    const next = constValue(findVariable(sourceCode, value));
    if (!next) break;
    value = unwrapped(next);
  }
  return value;
}

function memberKey(member, sourceCode) {
  if (!member.computed) return member.property.name;
  const key = throughConstants(member.property, sourceCode);
  if (key.type === 'TemplateLiteral' && !key.expressions.length) return key.quasis[0].value.cooked;
  if (key.type === 'Literal' && (typeof key.value === 'number' || typeof key.value === 'bigint'))
    return String(key.value);
  return key.value;
}

function readsSeparateValue(member, { type, sourceCode }) {
  const call = member.parent;
  const method = call.type === 'CallExpression' && call.callee === member;
  const name = memberKey(member, sourceCode);
  if (type === 'storage') {
    if (!method) return name !== 'buffer';
    return typeof name === 'string' && !KEEPS_STORAGE.has(name);
  }
  return !method || MATH_READS.has(name) || (type === 'Vector2' && name === 'cross');
}

function forwardsValue(parent, value, flow) {
  if (parent.type === 'ConditionalExpression') return parent.test !== value;
  if (parent.type === 'TSAsExpression' || parent.type === 'TSNonNullExpression') return true;
  if (parent.type === 'TSSatisfiesExpression' || parent.type === 'TSTypeAssertion') return true;
  if (!flow) return false;
  if (parent.type === 'ChainExpression') return true;
  if (parent.type === 'LogicalExpression') return parent.operator !== '&&' || parent.right === value;
  if (parent.type === 'MemberExpression') return parent.object === value && !readsSeparateValue(parent, flow);
  if (parent.type !== 'CallExpression') return false;
  const { callee } = parent;
  return (
    callee === value ||
    (flow.type !== 'storage' &&
      parent.arguments.length === 1 &&
      parent.arguments[0] === value &&
      callee.type === 'MemberExpression' &&
      RENDERER_TARGETS.has(memberKey(callee, flow.sourceCode)))
  );
}

// Stop at a component read, or follow the value to its local binding.
function localUse(node, flow) {
  for (let value = node; value.parent; value = value.parent) {
    const parent = value.parent;
    if (parent.type === 'VariableDeclarator') return parent.init === value ? parent.id : null;
    if (forwardsValue(parent, value, flow)) continue;
    if (parent.type === 'MemberExpression' && parent.object === value) {
      if (flow) return parent;
      continue;
    }
    if (parent.type === 'CallExpression' && parent.callee === value) continue;
    return null;
  }
  return null;
}

// A caller can keep a returned value across frames, even as a field of a snapshot.
function retainedValue({ identifier, init }, flow) {
  if (init) return false;
  for (let value = identifier; value.parent; value = value.parent) {
    const parent = value.parent;
    if (parent.type === 'ReturnStatement' || parent.type === 'ArrayExpression') return true;
    if (parent.type === 'Property' && parent.value === value) return true;
    if (parent.type === 'AssignmentExpression' && parent.right === value) return true;
    if (forwardsValue(parent, value, flow)) continue;
    return false;
  }
  return false;
}

function localTemporary(node, sourceCode, type = 'storage') {
  const flow = { type, sourceCode };
  const use = localUse(node, flow);
  if (!use) return false;
  if (use.type !== 'Identifier') return true;
  return !findVariable(sourceCode, use)?.references.some((ref) => retainedValue(ref, flow));
}

const KEY_COLLECTIONS = new Set(['Map', 'Set', 'WeakMap', 'WeakSet']);
const COLLECTIONS = new Set([...KEY_COLLECTIONS, 'Array']);
const BUFFER_VIEW =
  /^(?:DataView|(?:Uint8Clamped|(?:Int|Uint)(?:8|16|32)|Big(?:Int|Uint)64|Float(?:16|32|64))Array)$/;

function temporaryView(node, sourceCode, binding) {
  const flow = { type: 'storage', sourceCode };
  let value = node;
  while (value.parent && forwardsValue(value.parent, value, flow)) value = value.parent;
  const use = binding ? binding(value, sourceCode) : localUse(value);
  return use || argumentGarbage(value, sourceCode) === 'temporaryArray';
}

function bufferAllocation(node, sourceCode) {
  const { callee } = node;
  if (callee.type !== 'Identifier') return null;
  const storage = callee.name === 'ArrayBuffer' || callee.name === 'SharedArrayBuffer';
  if (!storage && !BUFFER_VIEW.test(callee.name)) return null;
  if (findVariable(sourceCode, callee)?.defs.length) return null;
  let buffer = node.arguments[0];
  while (buffer?.type === 'TSAsExpression' || buffer?.type === 'TSNonNullExpression')
    buffer = buffer.expression;
  if (
    buffer?.type === 'MemberExpression' &&
    (buffer.computed ? buffer.property.value : buffer.property.name) === 'buffer' &&
    !storage
  )
    return temporaryView(node, sourceCode) ? 'newBufferView' : null;
  if (!temporaryView(node, sourceCode, localTemporary)) return null;
  return callee.name === 'DataView' ? 'newBufferView' : 'newStorage';
}

function typedArrayFactory(receiver, sourceCode) {
  return (
    receiver.type === 'Identifier' &&
    receiver.name !== 'DataView' &&
    BUFFER_VIEW.test(receiver.name) &&
    !findVariable(sourceCode, receiver)?.defs.length
  );
}

function sameReceiver(left, right, sourceCode) {
  const a = unwrapped(left);
  const b = unwrapped(right);
  if (a.type !== b.type) return false;
  if (a.type === 'ThisExpression') return true;
  if (a.type === 'Identifier')
    return a.name === b.name && findVariable(sourceCode, a) === findVariable(sourceCode, b);
  if (a.type !== 'MemberExpression') return false;
  const key = memberKey(a, sourceCode);
  return (
    typeof key === 'string' &&
    (a.property.type === 'PrivateIdentifier') === (b.property.type === 'PrivateIdentifier') &&
    key === memberKey(b, sourceCode) &&
    sameReceiver(a.object, b.object, sourceCode)
  );
}

const noGroupCopy = {
  meta: {
    type: 'problem',
    messages: {
      groupCopy:
        'Copying a growing group on every insertion takes quadratic work. Keep one array per key and append to it.',
    },
    schema: [],
  },
  create(context) {
    const { sourceCode } = context;
    return {
      "CallExpression[callee.computed=false][callee.property.name='set']"(call) {
        const [key, list] = call.arguments;
        if (list?.type !== 'ArrayExpression' || list.elements.length < 2) return;
        const spread = list.elements[0];
        if (spread?.type !== 'SpreadElement') return;
        const value = spread.argument;
        const get =
          value.type === 'LogicalExpression' && ['??', '||'].includes(value.operator) ? value.left : value;
        if (
          get.type !== 'CallExpression' ||
          get.callee.computed ||
          nameOf(get.callee) !== 'get' ||
          get.callee.type !== 'MemberExpression' ||
          get.arguments.length !== 1 ||
          !sameReceiver(call.callee.object, get.callee.object, sourceCode) ||
          !sameReceiver(key, get.arguments[0], sourceCode)
        )
          return;
        for (let parent = call.parent; parent && !isFunction(parent); parent = parent.parent) {
          if (
            [
              'ForOfStatement',
              'ForInStatement',
              'ForStatement',
              'WhileStatement',
              'DoWhileStatement',
            ].includes(parent.type)
          ) {
            context.report({ node: spread, messageId: 'groupCopy' });
            break;
          }
        }
      },
    };
  },
};

// A bounded cache can track recency without generating a stream of deleted entries in its map.
function reinsertedKey(call, sourceCode) {
  const statement = call.parent;
  if (statement.type !== 'ExpressionStatement' || statement.parent.type !== 'BlockStatement') return false;
  const { body } = statement.parent;
  const prior = body[body.indexOf(statement) - 1]?.expression;
  return (
    prior?.type === 'CallExpression' &&
    prior.callee.type === 'MemberExpression' &&
    !prior.callee.computed &&
    nameOf(prior.callee) === 'delete' &&
    prior.arguments.length === 1 &&
    call.arguments.length > 0 &&
    sameReceiver(prior.callee.object, call.callee.object, sourceCode) &&
    sameReceiver(prior.arguments[0], call.arguments[0], sourceCode)
  );
}

// Look for an unconditional clear before the write, including one outside its loop.
function clearedBefore(call, sourceCode) {
  if (call.callee.type !== 'MemberExpression') return false;
  for (let child = call; child.parent && !isFunction(child.parent); child = child.parent) {
    if (child.parent.type !== 'BlockStatement') continue;
    for (const statement of child.parent.body) {
      if (statement === child) break;
      const expression = statement.expression;
      if (expression?.type !== 'CallExpression' || expression.arguments.length !== 0) continue;
      const { callee } = expression;
      if (
        callee.type === 'MemberExpression' &&
        memberKey(callee, sourceCode) === 'clear' &&
        sameReceiver(callee.object, call.callee.object, sourceCode)
      )
        return true;
    }
  }
  return false;
}

// A local list that only receives pushes and is read by index never hands its storage to the caller.
function isLocalList(array, sourceCode) {
  if (array.elements.length !== 0) return false;
  let value = array;
  while (value.parent.type === 'TSAsExpression' || value.parent.type === 'TSSatisfiesExpression')
    value = value.parent;
  const declaration = value.parent;
  if (declaration.type !== 'VariableDeclarator' || declaration.init !== value) return false;
  if (declaration.id.type !== 'Identifier' || declaration.parent.kind !== 'const') return false;
  const variable = findVariable(sourceCode, declaration.id);
  if (!variable) return false;
  let pushed = false;
  for (const ref of variable.references) {
    if (ref.init) continue;
    if (ref.from.variableScope !== variable.scope.variableScope) return false;
    const member = ref.identifier.parent;
    if (member.type !== 'MemberExpression' || member.object !== ref.identifier) return false;
    const call = member.parent.type === 'CallExpression' && member.parent.callee === member;
    if (!call && (member.computed || nameOf(member) === 'length')) continue;
    if (!call || member.computed || nameOf(member) !== 'push') return false;
    pushed = true;
  }
  return pushed;
}

function arrayGarbage(node, sourceCode) {
  return isLocalList(node, sourceCode) ? 'localList' : argumentGarbage(node, sourceCode);
}

// A map or set retains a key by identity. A typed array's set copies its input instead.
function storesKey(callee, sourceCode) {
  if (callee.type !== 'MemberExpression') return false;
  const receiver = throughConstants(callee.object, sourceCode);
  const declaration = receiver.type === 'Identifier' ? receiver : unwrapped(callee.object);
  const binding = declaration.type === 'Identifier' ? findVariable(sourceCode, declaration)?.defs[0] : null;
  const type =
    receiver.type === 'NewExpression'
      ? throughConstants(receiver.callee, sourceCode)
      : binding?.name?.typeAnnotation?.typeAnnotation?.typeName;
  return (
    type?.type === 'Identifier' &&
    KEY_COLLECTIONS.has(type.name) &&
    !findVariable(sourceCode, type)?.defs.length
  );
}

// When the call returns a value it may own the array, as in copyInto([], input).
function argumentGarbage(node, sourceCode) {
  for (let value = node; value.parent; value = value.parent) {
    const parent = value.parent;
    if (parent.type === 'CallExpression') {
      if (!parent.arguments.includes(value)) return null;
      const { callee } = parent;
      const name = callee.type === 'MemberExpression' ? memberKey(callee, sourceCode) : nameOf(callee);
      if (
        (name === 'set' || name === 'add') &&
        parent.arguments[0] === value &&
        storesKey(callee, sourceCode)
      )
        return null;
      if (name === 'set') {
        if (parent.arguments[0] === value) return 'temporaryArray';
        return parent.arguments[1] === value && clearedBefore(parent, sourceCode) ? 'recreatedList' : null;
      }
      if (name === 'push' || name === 'unshift' || name === 'splice') return null;
      const call = parent.parent.type === 'ChainExpression' ? parent.parent : parent;
      return call.parent.type === 'ExpressionStatement' ? 'temporaryArray' : null;
    }
    if (parent.type === 'ConditionalExpression' && parent.test !== value) continue;
    if (parent.type === 'LogicalExpression' && parent.right === value) continue;
    if (parent.type === 'TSAsExpression' || parent.type === 'TSNonNullExpression') continue;
    if (parent.type === 'TSSatisfiesExpression' || parent.type === 'TSTypeAssertion') continue;
    return null;
  }
  return null;
}

function schedulesTimer(callee, sourceCode) {
  if (callee.type !== 'Identifier' && callee.type !== 'MemberExpression') return false;
  const name = callee.computed ? callee.property.value : nameOf(callee);
  if (name !== 'setTimeout' && name !== 'setInterval') return false;
  if (callee.type === 'Identifier') return !findVariable(sourceCode, callee)?.defs.length;
  const receiver = callee.object;
  if (receiver.type !== 'Identifier') return false;
  if (receiver.name !== 'window' && receiver.name !== 'globalThis' && receiver.name !== 'self') return false;
  return !findVariable(sourceCode, receiver)?.defs.length;
}

function makesList(callee, name, sourceCode) {
  if (callee.object.type !== 'Identifier' || callee.computed) return false;
  const owner = callee.object.name;
  const isFactory =
    (owner === 'Object' && (name === 'keys' || name === 'entries' || name === 'values')) ||
    (owner === 'Array' && (name === 'from' || name === 'of'));
  return isFactory && !findVariable(sourceCode, callee.object)?.defs.length;
}

function usesDrawPrototype(node, sourceCode) {
  const receiver = node.callee.object;
  if (receiver.type !== 'Identifier' || receiver.name !== 'Object') return false;
  if (findVariable(sourceCode, receiver)?.defs.length) return false;
  const prototype = node.arguments[0];
  if (prototype?.type === 'Identifier')
    return findVariable(sourceCode, prototype)?.defs[0]?.type === 'Parameter';
  return prototype?.type === 'ObjectExpression';
}

const ARRAY_COPIES = [
  'slice',
  'concat',
  'flat',
  'flatMap',
  'map',
  'filter',
  'toSorted',
  'toReversed',
  'toSpliced',
];
const CALL_GARBAGE = Object.assign(
  Object.create(null),
  Object.fromEntries(ARRAY_COPIES.map((name) => [name, 'arrayCopy'])),
  {
    bind: 'bind',
  }
);

const CAMERA_MATRICES = new Set([
  'matrixWorld',
  'matrixWorldInverse',
  'projectionMatrix',
  'projectionMatrixInverse',
]);

// A binding reads the same camera for many surfaces. A returned scene snapshot can have a different lifetime.
function bindingMatrixClone(node) {
  const matrix = node.callee.object;
  if (node.arguments.length || matrix.type !== 'MemberExpression' || !CAMERA_MATRICES.has(nameOf(matrix)))
    return false;
  return bindingValue(node);
}

function bindingValue(node) {
  const fn = node.parent.type === 'ReturnStatement' ? node.parent.parent.parent : node.parent;
  if (!isFunction(fn) || returnedBy(fn) !== node) return false;
  const field = fn.parent;
  if (field.type !== 'Property' || nameOf(field) !== 'value') return false;
  const fields = field.parent.properties;
  return fields.some((f) => nameOf(f) === 'uniform') && fields.some((f) => nameOf(f) === 'godot');
}

const GARBAGE_SYNTAX = {
  ForOfStatement: () => 'forOf',
  ArrayPattern: () => 'arrayPattern',
  ArrayExpression: (node, sourceCode) =>
    node.elements.length === 1 && node.elements[0]?.type === 'MemberExpression' && bindingValue(node)
      ? 'bindingList'
      : arrayGarbage(node, sourceCode),
  AssignmentExpression: (node) =>
    nameOf(node.left) === 'length' && node.left.type === 'MemberExpression' ? 'lengthWrite' : null,
  SpreadElement: () => 'spread',
  NewExpression: (node, sourceCode) => {
    if (COLLECTIONS.has(nameOf(node.callee))) return 'newCollection';
    const name = threeConstructor(node.callee, sourceCode);
    if (BOUNDS.has(name)) return 'newBounds';
    if ((name === 'Matrix3' || name === 'Matrix4') && localUse(node)) return 'newMatrix';
    if (MATH_VALUES.has(name)) {
      if (bindingValue(node)) return 'bindingVector';
      if (localTemporary(node, sourceCode, name)) return 'newMathValue';
    }
    return bufferAllocation(node, sourceCode);
  },
  CallExpression: (node, sourceCode) => {
    if (schedulesTimer(node.callee, sourceCode)) return 'frameTimer';
    if (node.callee.type !== 'MemberExpression') return null;
    const name = nameOf(node.callee);
    const method = node.callee.computed ? node.callee.property.value : name;
    if (method === 'clone' && bindingMatrixClone(node)) return 'bindingMatrixClone';
    if ((method === 'set' || method === 'add') && reinsertedKey(node, sourceCode)) return 'reinsertedKey';
    if (method === 'subarray' && temporaryView(node, sourceCode)) return 'newBufferView';
    if (
      (method === 'from' || method === 'of') &&
      typedArrayFactory(node.callee.object, sourceCode) &&
      temporaryView(node, sourceCode, localTemporary)
    )
      return 'newStorage';
    if (name === 'toArray' && !node.callee.computed && node.arguments.length === 0) return 'missingTarget';
    if (makesList(node.callee, name, sourceCode)) return 'arrayCopy';
    if (name === 'create' && usesDrawPrototype(node, sourceCode)) return 'newPrototype';
    return CALL_GARBAGE[name];
  },
};

/** Reports each garbage form in `fn`, and each function built inside it, without entering that function. */
function reportGarbageIn(fn, context) {
  const keys = context.sourceCode.visitorKeys;
  const walk = (node) => {
    if (node !== fn && isFunction(node)) {
      context.report({ node, messageId: 'closure' });
      return;
    }
    const messageId = GARBAGE_SYNTAX[node.type]?.(node, context.sourceCode);
    if (messageId) context.report({ node, messageId });
    for (const key of keys[node.type] ?? []) {
      const child = node[key];
      if (Array.isArray(child)) child.forEach((item) => item && walk(item));
      else if (child?.type) walk(child);
    }
  };
  walk(fn);
}

const noGarbage = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'A function that runs every frame builds no garbage: no iterator, closure, spread, new collection, array copy or length write.',
    },
    messages: {
      forOf:
        'for...of runs an iterator, which allocates each frame. Use an index loop, or forEach with a callback kept at module level.',
      arrayPattern:
        'Array destructuring runs an iterator, which allocates each frame. Read the elements by index.',
      closure:
        'A function built here allocates each frame, and the variables it reads move to a context built on every call. Keep it at module level and pass it what it reads.',
      bothTags:
        'A function is @perFrame or @notPerFrame, not both. Keep the one that says how often it runs.',
      noReason: '@notPerFrame takes the reason the function runs only on a cache miss, after the tag.',
      spread:
        'A spread builds an array or object, and runs an iterator, each frame. Copy by index into a kept scratch.',
      newBounds:
        'A bounding volume also allocates its vectors or planes. Reuse an owned target and reset it before each measurement.',
      newMatrix:
        'A local three matrix allocates its elements each draw. Reuse owned scratch or replace a retained result when its inputs change.',
      newMathValue:
        'A temporary three.js math object allocates on each draw. Reuse an owned target and overwrite every component before reading it.',
      newBufferView:
        'Each view over an existing buffer allocates a wrapper. Reuse the view for the same storage, byte offset and length.',
      newStorage:
        'A temporary typed array or buffer allocates on each draw. Reuse owned storage and overwrite the active range.',
      newPrototype:
        'A different prototype for every draw makes property reads expensive. Pass the input directly or read its fields into a fixed shape.',
      newCollection:
        'A new collection each frame is garbage. Keep one at module level or on the owner, and clear it.',
      bind: 'bind builds a function each frame. Bind once where the owner is made, or pass the receiver as an argument.',
      temporaryArray:
        'An array argument allocates on each draw. Reuse storage owned by the caller, or write into the destination by index.',
      localList:
        'A local list filled with push allocates each draw. Reuse scratch storage and release the entries after the draw.',
      frameTimer:
        'Scheduling a timer each frame allocates work for the event loop. Keep one timer on the owner and track the last update.',
      reinsertedKey:
        'Deleting and immediately reinserting the same key can rebuild the table during draws. Keep recency separately from lookup.',
      recreatedList:
        'Clearing the map drops its lists every frame. Keep each list while its key is active and refill it with the current items.',
      bindingVector:
        'Building a vector in a binding allocates on every surface. Retain it until an input component changes.',
      bindingList:
        'Wrapping the same uniform in a new array allocates on every surface. Retain the list with its entry.',
      bindingMatrixClone:
        'Cloning a camera matrix in a binding allocates on every surface. Use matrixResult to retain a snapshot until a component changes.',
      missingTarget:
        'Calling toArray() without a target can allocate a new array per draw. Pass the target and offset or write the fields directly.',
      arrayCopy: 'This call returns a new array each frame. Loop by index and write into a kept array.',
      lengthWrite:
        'A length write frees the backing store when far under capacity, so the next frame allocates it again. Shrink with truncate (@textscene/utils/truncate).',
    },
    schema: [],
  },
  create(context) {
    const { sourceCode } = context;
    const collector = rootCollector(sourceCode);
    return {
      'FunctionDeclaration, FunctionExpression, ArrowFunctionExpression'(fn) {
        collector.visitFunction(fn);
        if (collector.lacksColdReason(fn)) context.report({ node: fn, messageId: 'noReason' });
        if (isTagged(fn, sourceCode) && isColdTagged(fn, sourceCode))
          context.report({ node: fn, messageId: 'bothTags' });
      },
      [FRAME_HOOK_SITES]: collector.visitHookSite,
      'Program:exit'() {
        perFrameFunctions(sourceCode, collector.roots).forEach((fn) => reportGarbageIn(fn, context));
      },
    };
  },
};

/** Follow this through arrows up to the class member that supplies its receiver. */
function collectMethodCall(callee, sourceCode, methodCalls) {
  if (callee.object.type !== 'ThisExpression') return;
  const key = callee.computed ? callee.property.value : callee.property.name;
  if (typeof key !== 'string') return;
  const callers = [];
  for (let at = callee.parent; at; at = at.parent) {
    if (!isFunction(at)) continue;
    if (isColdTagged(at, sourceCode)) return;
    callers.push(at);
    const member = at.parent;
    if (member.parent?.type !== 'ClassBody') {
      if (at.type === 'ArrowFunctionExpression') continue;
      return;
    }
    const target = member.parent.body.find(
      (part) =>
        part.static === member.static &&
        isFunction(part.value) &&
        (part.key?.type === 'PrivateIdentifier') === (callee.property.type === 'PrivateIdentifier') &&
        (part.computed ? part.key?.value : part.key?.name) === key
    );
    const method = functionIn(target?.value);
    if (!method) return;
    for (const caller of callers) {
      if (!methodCalls.has(caller)) methodCalls.set(caller, new Set());
      methodCalls.get(caller).add(method);
    }
    return;
  }
}

// Object3D.js:924-989
const TREE_WALKS = new Set([
  'traverse',
  'traverseVisible',
  'getObjectByName',
  'getObjectById',
  'getObjectByProperty',
  'getObjectsByProperty',
]);

const noSceneTraversal = {
  meta: {
    type: 'problem',
    docs: { description: 'A frame pass reuses the camera draw list or a tracked set of objects.' },
    messages: {
      sceneTraversal:
        'This searches the object tree every frame. Reuse the view or caster list, an object reference or a tracked set.',
    },
    schema: [],
  },
  create(context) {
    const { sourceCode } = context;
    if (!sourceCode.text.includes('traverse') && !sourceCode.text.includes('getObject')) return {};
    const collector = rootCollector(sourceCode);
    const walks = [];
    const methodCalls = new Map();
    return {
      'FunctionDeclaration, FunctionExpression, ArrowFunctionExpression': (fn) => collector.visitFunction(fn),
      [FRAME_HOOK_SITES]: collector.visitHookSite,
      'CallExpression[callee.type="MemberExpression"]'(call) {
        const { callee } = call;
        collectMethodCall(callee, sourceCode, methodCalls);
        const method = callee.computed ? callee.property.value : callee.property.name;
        if (TREE_WALKS.has(method)) walks.push(call);
      },
      'Program:exit'() {
        if (!walks.length) return;
        const frames = perFrameFunctions(sourceCode, collector.roots, methodCalls);
        for (const node of walks) {
          for (let at = node.parent; at; at = at.parent) {
            if (!isFunction(at)) continue;
            if (isColdTagged(at, sourceCode)) break;
            if (!frames.has(at)) continue;
            context.report({ node, messageId: 'sceneTraversal' });
            break;
          }
        }
      },
    };
  },
};

const noDirectSceneRender = {
  meta: {
    type: 'problem',
    docs: { description: 'Draw a 3D world through the scene culling pass.' },
    messages: {
      directRender:
        'Use renderScene3D or renderProbeFace3D to update transforms and reuse the camera draw list.',
    },
    schema: [],
  },
  create(context) {
    return {
      'CallExpression[callee.type="MemberExpression"]'(node) {
        const { callee } = node;
        const method = callee.computed ? callee.property.value : callee.property.name;
        if (method !== 'render' || node.arguments.length < 2) return;
        const target = nameOf(unwrapped(node.arguments[0]));
        if (target === 'world' || target === 'scene' || target?.endsWith('Scene'))
          context.report({ node, messageId: 'directRender' });
      },
    };
  },
};

export const frameGarbagePlugin = {
  meta: {
    name: 'frame',
    version: pluginVersion(import.meta.url),
  },
  rules: {
    'no-garbage': noGarbage,
    'no-group-copy': noGroupCopy,
    'use-box-transform': useBoxTransform,
    'no-scene-traversal': noSceneTraversal,
    'no-direct-scene-render': noDirectSceneRender,
  },
};
