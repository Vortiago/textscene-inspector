import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

import { encodeGif, scaleToWidth } from '../../../gif/encodeGif.mjs';
import { OUT } from './paths.mjs';
import { EDITOR_PART } from './workbench.mjs';

// The README shows a GIF at most this wide, and a wider one only adds bytes.
const GIF_WIDTH = 960;

/** Screenshots the editor area once after each `drawFrame(i)`, then writes `<OUT>/<key>.gif`. */
export async function recordEditorGif(page, { key, framesPerSecond, frameCount, drawFrame }) {
  const editorArea = await page.locator(EDITOR_PART).first().boundingBox();
  const frames = [];
  for (let i = 0; i < frameCount; i++) {
    await drawFrame(i);
    frames.push(scaleToWidth(PNG.sync.read(await page.screenshot({ clip: editorArea })), GIF_WIDTH));
  }
  const gif = `${OUT}/${key}.gif`;
  writeFileSync(gif, encodeGif(frames, framesPerSecond));
  console.log(`[vscode]   ${frameCount} frames → ${gif}`);
}
