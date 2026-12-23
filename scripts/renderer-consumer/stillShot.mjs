import { RENDER_TIMEOUT_MS } from './pollInk.mjs';

/** Software GL draws a frame in well under this, so two shots this far apart that match show a still view. */
const STILL_INTERVAL_MS = 1000;

/** A shot of `#viewport` that equals the one before it, so the view has drawn what it will draw. */
export async function stillShot(page) {
  const viewport = page.locator('#viewport');
  const deadline = Date.now() + RENDER_TIMEOUT_MS;
  let last = await viewport.screenshot();
  let count = 1;
  while (Date.now() < deadline) {
    await page.waitForTimeout(STILL_INTERVAL_MS);
    const shot = await viewport.screenshot();
    if (shot.equals(last)) return shot;
    last = shot;
    count++;
  }
  throw new Error(
    `expected two equal shots of #viewport in a row within ${RENDER_TIMEOUT_MS} ms, got ${count} that differ`
  );
}
