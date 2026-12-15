/* global document, requestAnimationFrame, HTMLInputElement */ // Used only inside frame.evaluate() callbacks.

import { sleep } from './platform.mjs';
import { recordEditorGif } from './gif.mjs';
import { frameShowing, openTab, selectNode } from './workbench.mjs';

const FRAMES_PER_SECOND = 20;
// A frame waits for the scrubber's React update, then for the render that draws the new pose.
const FRAME_SETTLE_MS = 250;

/**
 * Selects the node named `playerName`, then plays and pauses its `clip` from the Animation tab, so
 * the scrubber drives the pose. It writes `<OUT>/<key>.gif` from one pass over the clip.
 */
export async function recordClipGif(page, { playerName, clip, key }) {
  const frame = await frameShowing(page, playerName);
  await selectNode(frame, await nodePathEndingIn(frame, playerName));
  await openTab(frame, 'Animation');
  await frame.locator('label:has(> span:text-is("Animation")) select').selectOption(clip);
  // Exact text: a loose 'Play' also matches the toolbar's 'Display' button.
  await frame.locator('button:text-is("Play")').click();
  await sleep(500);
  await frame.locator('button:text-is("Pause")').click();

  const duration = Number(await frame.getByLabel('Timeline').getAttribute('max'));
  if (!(duration > 0)) throw new Error(`expected a clip with a duration, got ${duration}`);
  // The last frame stops one step short of the end, which is the first frame of a looping clip.
  await recordEditorGif(page, {
    key,
    framesPerSecond: FRAMES_PER_SECOND,
    frameCount: Math.round(duration * FRAMES_PER_SECOND),
    // A seek, not playback: software GL draws far slower than real time, so only a seek gives even frames.
    drawFrame: (i) => seek(frame, i / FRAMES_PER_SECOND),
  });
}

async function nodePathEndingIn(frame, nodeName) {
  const path = await frame.evaluate(
    (n) => document.querySelector(`[data-node-path$="/${n}"]`)?.getAttribute('data-node-path') ?? null,
    nodeName
  );
  if (!path) throw new Error(`expected a scene-tree row named "${nodeName}", found none`);
  return path;
}

/** Moves the scrubber the way a drag does: React reads the native value setter and an input event. */
async function seek(frame, seconds) {
  await frame.evaluate((value) => {
    const scrubber = document.querySelector('input[aria-label="Timeline"]');
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setValue.call(scrubber, String(value));
    scrubber.dispatchEvent(new Event('input', { bubbles: true }));
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, seconds);
  await sleep(FRAME_SETTLE_MS);
}
