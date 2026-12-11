import { PNG } from 'pngjs';

/* global document, window */ // The `page.evaluate` callbacks run in the browser.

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

/** `play` or `pause` on every firefly of the level, so frames hold still while a check compares them. */
export function setFirefliesPlaying(page, isPlaying) {
  return page.evaluate(
    async (method) => {
      const fireflies = window.glowGarden.scene().getNode('Fireflies').getChildren();
      await Promise.all(fireflies.map((firefly) => firefly.getNode('AnimationPlayer').call(method)));
    },
    isPlaying ? 'play' : 'pause'
  );
}

/** The game window as `captureImage` gives it, as base64. */
export function captureWindow(page) {
  return page.evaluate(async () => {
    const bytes = new Uint8Array(await (await window.glowGarden.capture()).arrayBuffer());
    let text = '';
    for (const byte of bytes) text += String.fromCharCode(byte);
    return window.btoa(text);
  });
}

/** Resizes the element the view fills, and waits for the view to settle at that size. */
export async function resizeGame(page, { width, height }) {
  await page.evaluate(
    ({ w, h }) => Object.assign(document.getElementById('game').style, { width: `${w}px`, height: `${h}px` }),
    { w: width, h: height }
  );
  await page.waitForTimeout(RESIZE_SETTLE_MS);
  await captureWindow(page);
}

/** A resize reaches the view on the next observer callback and frame. */
const RESIZE_SETTLE_MS = 500;

/** Presses the keys toward `target` until the keeper stands on it or leaves the level. */
export async function walkTo(page, target) {
  const { level } = await gameState(page);
  await letGoOnLevelSwitch(page, level);
  for (let step = 0; step < 300; step++) {
    // The game names the old level until a switch ends, so a press sent mid-switch would land in the new one.
    const { keeper, level: now, isSwitching } = await gameState(page);
    if (now !== level || isSwitching) return;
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

/** Lets go of the keys and drops each press while the game leaves `level`: a test's own release is late. */
async function letGoOnLevelSwitch(page, level) {
  await page.evaluate((from) => {
    const drop = (event) => event.stopImmediatePropagation();
    const watchEnd = () => {
      if (window.glowGarden.state().isSwitching) window.requestAnimationFrame(watchEnd);
      else window.removeEventListener('keydown', drop, true);
    };
    const watchStart = () => {
      const { level: now, isSwitching } = window.glowGarden.state();
      if (now === from && !isSwitching) return window.requestAnimationFrame(watchStart);
      window.dispatchEvent(new Event('blur'));
      window.addEventListener('keydown', drop, true);
      watchEnd();
    };
    window.requestAnimationFrame(watchStart);
  }, level);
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
