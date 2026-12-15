import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PNG } from 'pngjs';

import { OUT, TMP } from './paths.mjs';
import { EDITOR_PART } from './workbench.mjs';

// The CommonJS build: Vitest resolves a default import to the ESM build, which exports no default.
const { GIFEncoder, quantize, applyPalette } = createRequire(import.meta.url)('gifenc');

// The README shows a GIF at most this wide, and a wider one only adds bytes.
const GIF_WIDTH = 960;
// The last palette slot marks a pixel the previous frame already shows.
const UNCHANGED = 255;
// Every fourth pixel of every frame is enough to choose the palette, at a quarter of the work.
const PALETTE_SAMPLE_STEP = 4;

/** Screenshots the editor area once after each `drawFrame(i)`, then writes `<OUT>/<key>.gif`. */
export async function recordEditorGif(page, { key, framesPerSecond, frameCount, drawFrame }) {
  const frameDir = `${TMP}/vsc-gif-frames/${key}`;
  rmSync(frameDir, { recursive: true, force: true });
  mkdirSync(frameDir, { recursive: true });
  const editorArea = await page.locator(EDITOR_PART).first().boundingBox();
  for (let i = 0; i < frameCount; i++) {
    await drawFrame(i);
    await page.screenshot({ path: `${frameDir}/${String(i).padStart(3, '0')}.png`, clip: editorArea });
  }
  const gif = `${OUT}/${key}.gif`;
  writeGifFromFrames(frameDir, gif, framesPerSecond);
  console.log(`[vscode]   ${frameCount} frames → ${gif}`);
}

/** The PNG frames of `frameDir`, in name order, as one looping GIF. */
export function writeGifFromFrames(frameDir, gif, framesPerSecond) {
  const frames = readdirSync(frameDir)
    .filter((name) => name.endsWith('.png'))
    .sort()
    .map((name) => PNG.sync.read(readFileSync(`${frameDir}/${name}`)));
  if (!frames.length) throw new Error(`expected PNG frames in ${frameDir}, found none`);
  writeFileSync(
    gif,
    encodeGif(
      frames.map((frame) => scaleToWidth(frame, GIF_WIDTH)),
      framesPerSecond
    )
  );
}

/** One palette for every frame, so the colours hold still from frame to frame. */
export function encodeGif(frames, framesPerSecond) {
  const colours = quantize(paletteSample(frames), UNCHANGED);
  // Padded, so the UNCHANGED slot sits at its index even when the frames hold few colours.
  const palette = [
    ...colours,
    ...Array.from({ length: UNCHANGED - colours.length }, () => [0, 0, 0]),
    [0, 0, 0],
  ];
  const encoder = GIFEncoder();
  const delay = Math.round(1000 / framesPerSecond);
  let previous = null;
  for (const { data, width, height } of frames) {
    const index = applyPalette(data, palette.slice(0, UNCHANGED));
    const drawn = previous ? keepUnchanged(index, previous) : index;
    encoder.writeFrame(drawn, width, height, {
      // The first frame's palette becomes the global table, so no later frame repeats it.
      palette: previous ? undefined : palette,
      delay,
      repeat: 0,
      transparent: Boolean(previous),
      transparentIndex: UNCHANGED,
      // Dispose 1 keeps the last frame under this one, so an UNCHANGED pixel shows it through.
      dispose: 1,
    });
    previous = index;
  }
  encoder.finish();
  return encoder.bytes();
}

/** A pixel the last frame already shows becomes UNCHANGED, which the GIF compresses to almost nothing. */
function keepUnchanged(index, previous) {
  const drawn = index.slice();
  for (let i = 0; i < drawn.length; i++) if (drawn[i] === previous[i]) drawn[i] = UNCHANGED;
  return drawn;
}

function paletteSample(frames) {
  const pixelsPerFrame = Math.ceil(frames[0].data.length / 4 / PALETTE_SAMPLE_STEP);
  const sample = new Uint8Array(pixelsPerFrame * frames.length * 4);
  let at = 0;
  for (const { data } of frames) {
    for (let i = 0; i < data.length; i += 4 * PALETTE_SAMPLE_STEP) {
      sample.set(data.subarray(i, i + 4), at);
      at += 4;
    }
  }
  return sample.subarray(0, at);
}

/** An area average, so a downscaled line of text keeps its weight instead of dropping pixels. */
export function scaleToWidth(frame, targetWidth) {
  const { data, width, height } = frame;
  if (width <= targetWidth) return frame;
  const scale = width / targetWidth;
  const targetHeight = Math.round(height / scale);
  const out = new Uint8Array(targetWidth * targetHeight * 4);
  for (let y = 0; y < targetHeight; y++) {
    const y0 = Math.floor(y * scale);
    const y1 = Math.min(height, Math.max(y0 + 1, Math.floor((y + 1) * scale)));
    for (let x = 0; x < targetWidth; x++) {
      const x0 = Math.floor(x * scale);
      const x1 = Math.min(width, Math.max(x0 + 1, Math.floor((x + 1) * scale)));
      const sum = [0, 0, 0, 0];
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * width + sx) * 4;
          for (let c = 0; c < 4; c++) sum[c] += data[i + c];
        }
      }
      const count = (y1 - y0) * (x1 - x0);
      const o = (y * targetWidth + x) * 4;
      for (let c = 0; c < 4; c++) out[o + c] = Math.round(sum[c] / count);
    }
  }
  return { data: out, width: targetWidth, height: targetHeight };
}
