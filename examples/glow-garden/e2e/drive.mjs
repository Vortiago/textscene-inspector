import { PNG } from 'pngjs';

/* global window */ // The `page.evaluate` callbacks run in the browser.

/** The view draws the 320 x 180 window at 2x into the 640 x 360 element at the page's corner. */
const SCALE = 2;

/** The game's own state: the keeper's position, the count, the level. */
export function gameState(page) {
  return page.evaluate(() => window.glowGarden.state());
}

/** `is_playing` of the node at `path` of the level the view shows. */
export function isPlaying(page, path) {
  return page.evaluate((nodePath) => window.glowGarden.scene().getNode(nodePath).call('is_playing'), path);
}

/** Presses the keys toward `target` until the keeper stands on it or leaves the level. */
export async function walkTo(page, target) {
  const { level } = await gameState(page);
  for (let step = 0; step < 300; step++) {
    const { keeper, level: now } = await gameState(page);
    if (now !== level) return;
    const dx = target.x - keeper.x;
    const dy = target.y - keeper.y;
    if (Math.hypot(dx, dy) < 4) return;
    const keys = [];
    if (Math.abs(dx) > 2) keys.push(dx > 0 ? 'ArrowRight' : 'ArrowLeft');
    if (Math.abs(dy) > 2) keys.push(dy > 0 ? 'ArrowDown' : 'ArrowUp');
    await holdKeys(page, keys, 60);
  }
  throw new Error(
    `expected the keeper to reach ${JSON.stringify(target)}, got ${JSON.stringify((await gameState(page)).keeper)}`
  );
}

export async function holdKeys(page, keys, milliseconds) {
  for (const key of keys) await page.keyboard.down(key);
  await page.waitForTimeout(milliseconds);
  for (const key of keys) await page.keyboard.up(key);
}

/** The pixels of the window square of `size` around the window point `at`, matching `isMatch`. */
export async function countPixels(page, at, size, isMatch) {
  const clip = {
    x: (at.x - size / 2) * SCALE,
    y: (at.y - size / 2) * SCALE,
    width: size * SCALE,
    height: size * SCALE,
  };
  const { data } = PNG.sync.read(await page.screenshot({ clip }));
  let count = 0;
  for (let i = 0; i < data.length; i += 4) if (isMatch(data[i], data[i + 1], data[i + 2])) count++;
  return count;
}

/** The pale yellow of a firefly's glow. */
export const isGlow = (r, g, b) => r > 200 && g > 180 && b < 160;
/** The red of the closed gate. */
export const isGate = (r, g, b) => r > 180 && g < 120 && b < 110;
