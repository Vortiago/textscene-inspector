import { isFunction } from '../eslintAst.mjs';
import { pluginVersion } from '../pluginVersion.mjs';
import { FRAME_HOOK_SITES, perFrameFunctions, rootCollector } from './frameGarbage.mjs';

/** WebGL2 calls that read back from the GPU process, so Chrome runs each as a synchronous round trip. */
const GPU_WAITS = new Set([
  'getParameter',
  'getError',
  'finish',
  'readPixels',
  'readRenderTargetPixels',
  'getBufferSubData',
  'clientWaitSync',
  'checkFramebufferStatus',
  'getProgramParameter',
  'getShaderParameter',
  'getProgramInfoLog',
  'getShaderInfoLog',
  'getUniformLocation',
  'getAttribLocation',
]);

function calledName(callee) {
  if (callee.type !== 'MemberExpression') return null;
  if (!callee.computed) return callee.property.name;
  return callee.property.type === 'Literal' ? callee.property.value : null;
}

/** Reports each GPU wait in `fn`. A function built inside it is a root of its own or runs once. */
function reportWaitsIn(fn, context) {
  const keys = context.sourceCode.visitorKeys;
  const walk = (node) => {
    if (node !== fn && isFunction(node)) return;
    if (node.type === 'CallExpression' && GPU_WAITS.has(calledName(node.callee))) {
      context.report({ node, messageId: 'gpuWait', data: { call: calledName(node.callee) } });
    }
    for (const key of keys[node.type] ?? []) {
      const child = node[key];
      if (Array.isArray(child)) child.forEach((item) => item && walk(item));
      else if (child?.type) walk(child);
    }
  };
  walk(fn);
}

const noGpuWait = {
  meta: {
    type: 'problem',
    docs: { description: 'A function that runs every frame makes no WebGL call that waits for the GPU.' },
    messages: {
      gpuWait:
        '{{call}} waits for every command already queued, so each frame stalls on it. Read it once, where the context is made, and keep the value.',
    },
    schema: [],
  },
  create(context) {
    const collector = rootCollector(context.sourceCode);
    return {
      'FunctionDeclaration, FunctionExpression, ArrowFunctionExpression': (fn) => collector.visitFunction(fn),
      [FRAME_HOOK_SITES]: collector.visitHookSite,
      'Program:exit'() {
        perFrameFunctions(context.sourceCode, collector.roots).forEach((fn) => reportWaitsIn(fn, context));
      },
    };
  },
};

export const gpuWaitPlugin = {
  meta: {
    name: 'gpu',
    version: pluginVersion(import.meta.url, new URL('frameGarbage.mjs', import.meta.url)),
  },
  rules: { 'no-wait': noGpuWait },
};
