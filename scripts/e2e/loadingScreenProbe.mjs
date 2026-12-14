import { LOADING_SCREEN_TESTID } from '../visual/preview/appContract.mjs';

/* global document, window */
// These exist only in the browser that runs the init script and the `page.evaluate` callbacks.

/** The first splash colour, the decoded image and the position of the live status over them. */
function recordScreen(testId) {
  const pollMs = 16;
  const seen = { wasShown: false, color: null, image: null, indicator: null };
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
    const imageWidth = image?.complete && image.naturalWidth > 0 ? image.naturalWidth : null;
    // Measure once, then again if a decoded project image takes the centre of the screen.
    if (seen.indicator && imageWidth === seen.image) return;
    seen.image = imageWidth;
    const status = screen.querySelector('[role="status"]');
    if (!status) return;
    const view = screen.getBoundingClientRect();
    const box = status.getBoundingClientRect();
    if (!box.width || !box.height || !view.width || !view.height) return;
    seen.indicator = {
      file: status.querySelector('bdi')?.textContent,
      centered: Math.abs(box.left + box.width / 2 - (view.left + view.width / 2)) <= 1,
      belowCenter: box.top > view.top + view.height / 2,
    };
  }, pollMs);
}

/** An init script and its argument, for a context's `addInitScript`. */
export const recordLoadingScreen = [recordScreen, LOADING_SCREEN_TESTID];

/** Starts the record in an open frame: VS Code rewrites its webview's document, which ends an init poll. */
export function recordLoadingScreenIn(frame) {
  return frame.evaluate(recordScreen, LOADING_SCREEN_TESTID);
}

export function readLoadingScreenSeen(frame) {
  return frame.evaluate(
    () => window.__loadingScreenSeen ?? { wasShown: false, color: null, image: null, indicator: null }
  );
}

export async function loadingScreenShown(frame) {
  return (await frame.locator(`[data-testid="${LOADING_SCREEN_TESTID}"]`).count()) > 0;
}
