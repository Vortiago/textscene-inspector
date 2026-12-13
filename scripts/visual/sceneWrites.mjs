/* global window */

/** How long a write waits for its node, which a sub-scene holds once it loads. */
const NODE_WAIT_MS = 10000;

/** Applies each `{ path, property, text }` write and `{ path, method, args }` call in order. */
export async function applySceneWrites(page, hostCalls = []) {
  if (hostCalls.length === 0) return;
  await page.waitForFunction(() => window.textscene !== undefined);
  await page.evaluate(writeInPage, { calls: hostCalls, waitMs: NODE_WAIT_MS });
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
