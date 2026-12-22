import { pluginVersion } from '../pluginVersion.mjs';
import { findVariable } from './frameGarbage.mjs';

function definition(source, id) {
  if (id.type === 'Identifier') return findVariable(source, id)?.defs[0];
}

function initializer(source, id) {
  const def = definition(source, id);
  if (def?.type === 'Variable' && def.parent.kind === 'const' && def.node.id.type === 'Identifier')
    return def.node.init;
}

function callsImport(source, call, module, name) {
  if (call?.type !== 'CallExpression') return false;
  const def = definition(source, call.callee);
  return (
    def?.type === 'ImportBinding' &&
    def.node.imported?.name === name &&
    def.parent.source.value.replace(/\.js$/, '').endsWith('/' + module)
  );
}

function isProjectedStep(source, object) {
  const def = definition(source, object);
  if (def?.type !== 'Parameter') return false;
  const callback = def.node;
  const fold = callback.parent;
  if (fold.type !== 'CallExpression' || fold.arguments[1] !== callback) return false;
  const method = fold.callee;
  if (method.type !== 'MemberExpression' || method.computed || method.property.name !== 'fold') return false;
  const param = callback.params[0];
  if (
    param.type !== 'ObjectPattern' ||
    !param.properties.some((prop) => !prop.computed && prop.key?.name === 'step' && prop.value === def.name)
  )
    return false;
  const receiver = method.object;
  const projection = receiver.type === 'Identifier' ? initializer(source, receiver) : receiver;
  return callsImport(source, projection, 'glbPoseTree', 'poseTree');
}

const noProjectedKey = {
  meta: {
    type: 'problem',
    docs: { description: 'Keep per-path results keyed by the stable live node across pose projections.' },
    messages: {
      projectedKey:
        'Rebuilding a pose tree replaces step.node and invalidates this cache. Use raw from the fold as the first argument.',
    },
    schema: [],
  },
  create(context) {
    const source = context.sourceCode;
    return {
      "CallExpression > MemberExpression.arguments[computed=false][property.name='node']"(key) {
        const call = key.parent;
        if (call.arguments[0] !== key) return;
        const cache = initializer(source, call.callee);
        if (!callsImport(source, cache, 'keptPerLivePath', 'keptPerLivePath')) return;
        if (isProjectedStep(source, key.object)) context.report({ node: key, messageId: 'projectedKey' });
      },
    };
  },
};

export const projectedKeyPlugin = {
  meta: {
    name: 'live',
    version: pluginVersion(import.meta.url, new URL('frameGarbage.mjs', import.meta.url)),
  },
  rules: { 'no-projected-key': noProjectedKey },
};
