import { LOADING_SCREEN_TESTID } from '../visual/preview/appContract.mjs';

/* global document, window */
// These exist only in the browser that runs the init script and the `page.evaluate` callbacks.

/** Keeps the screen's first colour and its splash image's width in `window.__loadingScreenSeen`. */
function recordScreen(testId) {
  const pollMs = 16;
  const seen = { wasShown: false, color: null, image: null };
  window.__loadingScreenSeen = seen;
  const poll = setInterval(() => {
    const screen = document.querySelector(`[data-testid="${testId}"]`);
    if (!screen) {
      if (seen.color !== null) clearInterval(poll);
      return;
    }
    seen.wasShown = true;
    seen.color ??= screen.style.backgroundColor || null;
    const image = screen.querySelector('img');
    if (image?.complete && image.naturalWidth > 0) seen.image ??= image.naturalWidth;
  }, pollMs);
}

/** An init script and its argument, for a context's `addInitScript`. */
export const recordLoadingScreen = [recordScreen, LOADING_SCREEN_TESTID];

/** Starts the record in an open frame: VS Code rewrites its webview's document, which ends an init poll. */
export function recordLoadingScreenIn(frame) {
  return frame.evaluate(recordScreen, LOADING_SCREEN_TESTID);
}

/** Whether the screen showed, its first splash colour and its image's width, null when it showed none. */
export function readLoadingScreenSeen(frame) {
  return frame.evaluate(() => window.__loadingScreenSeen ?? { wasShown: false, color: null, image: null });
}

export async function loadingScreenShown(frame) {
  return (await frame.locator(`[data-testid="${LOADING_SCREEN_TESTID}"]`).count()) > 0;
}
