/* global window, requestAnimationFrame */

/** Installs the counter in every page of `context`, ahead of the page's own scripts. */
export async function countReactCommits(context) {
  await context.addInitScript(installCounter);
}

/** Runs in the page. A page that already holds a DevTools hook keeps it, and `readReactCommits` throws. */
function installCounter() {
  const counts = { commits: 0, frames: 0, fiberRenderers: 0 };
  window.textsceneReactCommits = counts;
  const fiberRenderers = new Set();
  let nextRenderer = 1;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ ??= {
    supportsFiber: true,
    renderers: new Map(),
    inject(internals) {
      const renderer = nextRenderer++;
      if (internals.rendererPackageName === '@react-three/fiber') {
        fiberRenderers.add(renderer);
        counts.fiberRenderers += 1;
      }
      return renderer;
    },
    onCommitFiberRoot(renderer) {
      if (fiberRenderers.has(renderer)) counts.commits += 1;
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  };
  const countFrame = () => {
    counts.frames += 1;
    requestAnimationFrame(countFrame);
  };
  requestAnimationFrame(countFrame);
}

/** The commits and frames counted so far, read at a frame's start so a window holds whole frames. */
export async function readReactCommits(page) {
  const counts = await page.evaluate(
    () => new Promise((read) => requestAnimationFrame(() => read({ ...window.textsceneReactCommits })))
  );
  if (!counts.fiberRenderers)
    throw new Error('expected the commit counter to see a fiber renderer, got none');
  return counts;
}

/** Commits a frame between two reads, to two decimals: a budget compares counts, not noise. */
export function commitsPerFrame(before, after) {
  const frames = after.frames - before.frames;
  if (frames <= 0) throw new Error(`expected frames drawn between the reads, got ${frames}`);
  return Math.round(((after.commits - before.commits) / frames) * 100) / 100;
}
