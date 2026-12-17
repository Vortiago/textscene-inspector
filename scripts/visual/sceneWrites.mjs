/* global window */

/** How long a write waits for its node, which a sub-scene holds once it loads. */
const NODE_WAIT_MS = 10000;

/** Keep adjacent writes in one evaluation. Only an explicit settle waits for an intermediate frame. */
export async function applySceneWrites(page, hostCalls = [], settle) {
  if (hostCalls.length === 0) return;
  await page.waitForFunction(() => window.textscene !== undefined);
  let first = 0;
  for (let i = 0; i <= hostCalls.length; i++) {
    if (i < hostCalls.length && !hostCalls[i].settle) continue;
    if (i > first)
      await page.evaluate(writeInPage, { calls: hostCalls.slice(first, i), waitMs: NODE_WAIT_MS });
    if (i < hostCalls.length) {
      if (!settle) throw new Error('Expected a canvas to settle before the next edit');
      await settle();
    }
    first = i + 1;
  }
}

/** Resolve the node and value before profiling a write. The caller disposes the returned handle. */
export async function prepareSceneWrite(page, write) {
  await page.waitForFunction(() => window.textscene !== undefined);
  return page.evaluateHandle(writeInPage, { calls: [write], waitMs: NODE_WAIT_MS, prepare: true });
}

async function writeInPage({ calls, waitMs, prepare }) {
  const { scene, variant } = window.textscene;
  const nodeAt = async (path) => {
    const giveUpAt = Date.now() + waitMs;
    let node = scene.getNodeOrNull(path);
    while (!node && Date.now() < giveUpAt) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      node = scene.getNodeOrNull(path);
    }
    if (!node) throw new Error(`expected a node at ${path}, found none`);
    return node;
  };
  // `str_to_var` loads the file a `Resource("…")` names, which the scene does through `load`.
  const valueOf = async (text) => {
    const file = /^Resource\("([^"]+)"\)$/.exec(text)?.[1];
    return file ? scene.load(file) : variant(text);
  };
  for (const call of calls) {
    const node = await nodeAt(call.path);
    if ('property' in call) {
      const value = await valueOf(call.text);
      if (prepare)
        return {
          node,
          path: call.path,
          property: call.property,
          value,
          original: await node.get(call.property),
        };
      await node.set(call.property, value);
    } else await node.call(call.method, ...(await Promise.all(call.args.map(valueOf))));
  }
}

/** Selects the node at absolute `path` through the scene console, as a host's `selected` does. */
export async function selectThroughConsole(page, path) {
  await page.waitForFunction(() => window.textscene !== undefined);
  await page.waitForFunction((nodePath) => window.textscene.scene.getNodeOrNull(nodePath) !== null, path, {
    timeout: NODE_WAIT_MS,
  });
  await page.evaluate((nodePath) => window.textscene.select(window.textscene.scene.getNode(nodePath)), path);
}

/** Holds every view's shader `TIME` at `seconds`, as the scene console pins it. */
export async function pinShaderTimeThroughConsole(page, seconds) {
  await page.waitForFunction(() => window.textscene !== undefined);
  await page.evaluate((pinned) => window.textscene.pinShaderTime(pinned), seconds);
}
