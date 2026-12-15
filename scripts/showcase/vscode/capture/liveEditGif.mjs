import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

import { sleep } from './platform.mjs';
import { FIXTURES, OUT, TMP, WS } from './paths.mjs';
import { writeGif } from './gif.mjs';
import { EDITOR_PART } from './workbench.mjs';

// Each saved edit holds this long, so a reader can see the source and the preview agree.
const FRAMES_PER_SECOND = 2;
// The watcher, the extension host, then the webview's reparse and redraw.
const RELOAD_MS = 3500;

/** Each save writes the tracked fixture with `pattern` replaced, so the frames never compound. */
export async function recordLiveEditGif(page, { file, pattern, values, key }) {
  const path = `${WS}/${file}`;
  const original = readFileSync(`${FIXTURES}/${file}`, 'utf8');
  if (!pattern.test(original)) throw new Error(`expected ${pattern} in ${file}, found no match`);
  const frameDir = `${TMP}/vsc-gif-frames/${key}`;
  rmSync(frameDir, { recursive: true, force: true });
  mkdirSync(frameDir, { recursive: true });
  const editorArea = await page.locator(EDITOR_PART).first().boundingBox();
  try {
    for (const [i, value] of values.entries()) {
      writeFileSync(path, original.replace(pattern, value));
      await sleep(RELOAD_MS);
      await page.screenshot({ path: `${frameDir}/${String(i).padStart(3, '0')}.png`, clip: editorArea });
    }
  } finally {
    copyFileSync(`${FIXTURES}/${file}`, path);
  }
  const gif = `${OUT}/${key}.gif`;
  writeGif(frameDir, gif, FRAMES_PER_SECOND);
  console.log(`[vscode]   ${values.length} frames → ${gif}`);
}
