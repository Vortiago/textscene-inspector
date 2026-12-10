/**
 * Counts the commits of React Three Fiber's renderer, and the frames the page draws, through the
 * hook React DevTools reads. A commit in a steady frame is React work the frame did not need, and a
 * value it carries draws a frame late (#2426). The scene-render count sees only the scene's root.
 */

/* global window, requestAnimationFrame */ // The init script runs in the browser.

/** Installs the counter in every page of `context`, ahead of the page's own scripts. */
export async function countReactCommits(context) {
  await context.addInitScript(installCounter);
}

/** Runs in the page. A page that already holds a DevTools hook keeps it, and counts nothing. */
function installCounter() {
  const counts = { commits: 0, frames: 0 };
  window.textsceneReactCommits = counts;
  const fiberRenderers = new Set();
  let nextRenderer = 1;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ ??= {
    supportsFiber: true,
    renderers: new Map(),
    inject(internals) {
      const renderer = nextRenderer++;
      if (internals.rendererPackageName === '@react-three/fiber') fiberRenderers.add(renderer);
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

/** The commits and frames counted since the page loaded. */
export function readReactCommits(page) {
  return page.evaluate(() => ({ ...window.textsceneReactCommits }));
}

/** Commits a frame between two reads, to two decimals: a budget compares counts, not noise. */
export function commitsPerFrame(before, after) {
  const frames = after.frames - before.frames;
  if (frames <= 0) throw new Error(`expected frames drawn between the reads, got ${frames}`);
  return Math.round(((after.commits - before.commits) / frames) * 100) / 100;
}
