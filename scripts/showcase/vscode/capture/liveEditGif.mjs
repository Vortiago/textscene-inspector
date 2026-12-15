import { readFileSync, writeFileSync } from 'node:fs';

import { sleep } from './platform.mjs';
import { FIXTURES, WS } from './paths.mjs';
import { recordEditorGif } from './gif.mjs';
import { RELOAD_MS, restore } from './guideShots.mjs';

// Each saved edit holds this long, so a reader can see the source and the preview agree.
const FRAMES_PER_SECOND = 2;

/** Each save writes the tracked fixture with `pattern` replaced, so the frames never compound. */
export async function recordLiveEditGif(page, { file, pattern, values, key }) {
  const original = readFileSync(`${FIXTURES}/${file}`, 'utf8');
  if (!pattern.test(original)) throw new Error(`expected ${pattern} in ${file}, found no match`);
  try {
    await recordEditorGif(page, {
      key,
      framesPerSecond: FRAMES_PER_SECOND,
      frameCount: values.length,
      drawFrame: async (i) => {
        writeFileSync(`${WS}/${file}`, original.replace(pattern, values[i]));
        await sleep(RELOAD_MS);
      },
    });
  } finally {
    restore(file);
  }
}
