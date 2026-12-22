#!/usr/bin/env node
import { join } from 'node:path';
import { preview } from 'vite';
import { launchSwiftShaderBrowser } from '../../../scripts/showcase/browser.mjs';
import { attachDiagnostics, loggedErrors, previewPort } from '../../../scripts/visual/previewServer.mjs';
import {
  captureWindow,
  countPixels,
  gameState,
  holdKeys,
  isGate,
  isGlow,
  isPlaying,
  resizeGame,
  setFirefliesPlaying,
  walkTo,
} from './drive.mjs';

/* global window */ // The `page.waitForFunction` callback runs in the browser.

/** SwiftShader draws in software, so the first frames of the game take seconds. */
const START_TIMEOUT_MS = 90_000;
/** The `pulse` autoplay animation is 1.2 s long, so samples over it see the glow grow and shrink. */
const PULSE_SAMPLES = 8;
const PULSE_SAMPLE_MS = 150;
/** `collect` runs 0.4 s, and the game hides the firefly at its end. */
const COLLECT_WAIT_MS = 1000;
const LEVEL_1_FIREFLIES = [
  { x: 110, y: 45 },
  { x: 235, y: 70 },
  { x: 170, y: 130 },
];
const LEVEL_1_GATE = { x: 300, y: 90 };
const HOLLOW_START = { x: 290, y: 150 };
/** Open ground, where the keeper's lantern lights no firefly's square. */
const LEVEL_1_CLEARING = { x: 60, y: 150 };
/** The closed gate draws 24 x 88 px at 2x, and the `open` animation shrinks it to 15 % of its height. */
const OPEN_GATE_MAX_PIXELS = 500;
const CLOSED_GATE_MIN_PIXELS = 1500;

const failures = [];
function check(condition, message) {
  if (!condition) failures.push(message);
}

async function checkMove(page) {
  const before = await gameState(page);
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(400);
  check(await isPlaying(page, 'Keeper/Sprite'), 'expected the walk animation to play while a key is held');
  await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(200);
  const after = await gameState(page);
  check(
    after.keeper.x > before.keeper.x + 10,
    `expected the keeper to move right, got ${JSON.stringify(after.keeper)}`
  );
  check(!(await isPlaying(page, 'Keeper/Sprite')), 'expected the walk animation to stop once no key is held');
}

async function checkPulse(page) {
  const glow = [];
  for (let sample = 0; sample < PULSE_SAMPLES; sample++) {
    glow.push(await countPixels(page, LEVEL_1_FIREFLIES[0], 20, isGlow));
    await page.waitForTimeout(PULSE_SAMPLE_MS);
  }
  check(
    Math.max(...glow) - Math.min(...glow) > 50,
    `expected the firefly's pulse to grow and shrink its glow, got ${glow}`
  );
}

/** The element sizes the view draws the window into: smaller, wider and taller than the page's. */
const GAME_ELEMENT = { width: 640, height: 360 };
const RESIZED_ELEMENTS = [
  { width: 320, height: 180 },
  { width: 1000, height: 400 },
  { width: 400, height: 600 },
];

async function checkResize(page) {
  await setFirefliesPlaying(page, false);
  const windowImage = await captureWindow(page);
  const shown = await page.locator('#game').screenshot();
  for (const size of RESIZED_ELEMENTS) {
    await resizeGame(page, size);
    check(
      (await captureWindow(page)) === windowImage,
      `expected the same window image at ${JSON.stringify(size)}`
    );
  }
  await resizeGame(page, GAME_ELEMENT);
  check(
    Buffer.compare(await page.locator('#game').screenshot(), shown) === 0,
    'expected the frame after a live resize back to match the frame before it'
  );
  await setFirefliesPlaying(page, true);
}

async function checkCollect(page) {
  for (const firefly of LEVEL_1_FIREFLIES) await walkTo(page, firefly);
  await walkTo(page, LEVEL_1_CLEARING);
  await page.waitForTimeout(COLLECT_WAIT_MS);
  const { collected, isGateOpen } = await gameState(page);
  check(collected === 3, `expected 3 collected fireflies, got ${collected}`);
  for (const firefly of LEVEL_1_FIREFLIES) {
    const glow = await countPixels(page, firefly, 20, isGlow);
    check(
      glow === 0,
      `expected the firefly at ${JSON.stringify(firefly)} gone after its collect animation, got ${glow} glow pixels`
    );
  }
  check(isGateOpen, 'expected the gate to open once every firefly is collected');
  const gate = await countPixels(page, LEVEL_1_GATE, 48, isGate);
  check(
    gate < OPEN_GATE_MAX_PIXELS,
    `expected the open gate under ${OPEN_GATE_MAX_PIXELS} red pixels, got ${gate}`
  );
}

async function checkSwitch(page) {
  await walkTo(page, LEVEL_1_GATE);
  await page.waitForFunction(() => window.glowGarden.state().level === 'Hollow', null, {
    timeout: START_TIMEOUT_MS,
  });
  const { keeper, total } = await gameState(page);
  check(total === 4, `expected 4 fireflies in the Hollow, got ${total}`);
  // The walk lets go the frame the level switches, so the keeper takes no step in the Hollow.
  const fromStart = Math.hypot(keeper.x - HOLLOW_START.x, keeper.y - HOLLOW_START.y);
  check(fromStart < 3, `expected the keeper at the Hollow's start, got ${JSON.stringify(keeper)}`);
  // The Hollow's gate stands on the left, where the Meadow had open ground.
  const gate = await countPixels(page, { x: 20, y: 90 }, 48, isGate);
  check(
    gate > CLOSED_GATE_MIN_PIXELS,
    `expected the Hollow's closed gate on the left, got ${gate} red pixels`
  );
  await holdKeys(page, ['ArrowUp'], 300);
  check((await gameState(page)).keeper.y < 150, 'expected the keeper to move in the Hollow');
}

async function main() {
  const { port: preferred, strictPort } = previewPort('glowGarden');
  const server = await preview({
    root: join(import.meta.dirname, '..'),
    configFile: false,
    logLevel: 'error',
    preview: { host: '127.0.0.1', port: preferred, strictPort },
  });
  const { port } = server.httpServer.address();
  const browser = await launchSwiftShaderBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 700, height: 460 } });
    const diagnostics = attachDiagnostics(page);
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction(() => window.glowGarden, null, { timeout: START_TIMEOUT_MS });
    for (const step of [checkPulse, checkResize, checkMove, checkCollect, checkSwitch]) await step(page);
    for (const error of loggedErrors(diagnostics)) failures.push(`the page logged: ${error}`);
  } finally {
    await browser.close();
    await server.close();
  }
  if (failures.length > 0) {
    console.error(`[glow-garden] FAILED\n${failures.map((failure) => `  - ${failure}`).join('\n')}`);
    process.exitCode = 1;
    return;
  }
  console.log('[glow-garden] PASSED: pulse, resize, move, walk, collect, gate and scene switch');
}

await main();
