/**
 * Turning a directory of captured PNG frames into the GIF the gallery plays.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { encodeGif } from '../../gif/encodeGif.mjs';
import { FPS } from './clip.mjs';

/**
 * Crop every captured frame in place to a window. A 2D animation renders at the
 * full project-viewport size (positions are absolute); the GIF only needs the
 * region around the sprite, and cropping keeps it small.
 */
export async function cropFrames(framesDir, { x, y, w, h }) {
  const files = (await readdir(framesDir)).filter((f) => /^frame_\d+\.png$/.test(f));
  for (const f of files) {
    const src = PNG.sync.read(readFileSync(join(framesDir, f)));
    const cw = Math.min(w, src.width - x);
    const ch = Math.min(h, src.height - y);
    const dst = new PNG({ width: cw, height: ch });
    PNG.bitblt(src, dst, x, y, cw, ch, 0, 0);
    writeFileSync(join(framesDir, f), PNG.sync.write(dst));
  }
}

export async function writeFramesGif(framesDir, outPath) {
  const files = (await readdir(framesDir)).filter((f) => /^frame_\d+\.png$/.test(f)).sort();
  const frames = files.map((f) => PNG.sync.read(readFileSync(join(framesDir, f))));
  writeFileSync(outPath, encodeGif(frames, FPS));
}
