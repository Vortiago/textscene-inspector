/**
 * The rule that keeps a WebGL call that waits for the GPU out of per-frame code: each one stalls
 * the frame behind every command already queued.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { FRAME_HOOK_SITES, perFrameFunctions, rootCollector } from './frameGarbage.mjs';

/** WebGL2 calls that read back from the GPU process, so Chrome runs each as a synchronous round trip. */
const GPU_WAITS = new Set([
  'getParameter',
  'getError',
  'finish',
  'readPixels',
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

const calledName = (callee) =>
  callee.type === 'MemberExpression' && callee.property.type === 'Identifier' ? callee.property.name : null;

/** Reports each GPU wait in `fn`, without entering a function built inside it. */
function reportWaitsIn(fn, context) {
  const keys = context.sourceCode.visitorKeys;
  const walk = (node) => {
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

/** The version is a hash of this file, so ESLint's cache lints again when the rule changes. */
export const gpuWaitPlugin = {
  meta: {
    name: 'gpu',
    version: createHash('sha256')
      .update(readFileSync(new URL(import.meta.url)))
      .digest('hex')
      .slice(0, 12),
  },
  rules: { 'no-wait': noGpuWait },
};
