import { GIFEncoder, applyPalette, quantize } from './gifenc.mjs';

// The last palette slot marks a pixel the previous frame already shows.
const UNCHANGED = 255;
// Prime, so each row samples other columns than the last, and a 1 px vertical line gets in.
const PALETTE_SAMPLE_STEP = 7;

/**
 * One palette for every frame, so the colours hold still from frame to frame.
 *
 * @canonical Encode RGBA frames as one looping GIF
 */
export function encodeGif(frames, framesPerSecond) {
  if (!frames.length) throw new Error('expected at least one frame, got none');
  const colours = quantize(paletteSample(frames), UNCHANGED);
  // Padded, so the UNCHANGED slot sits at its index even when the frames hold few colours.
  const palette = Array.from({ length: UNCHANGED + 1 }, (_, i) => colours[i] ?? [0, 0, 0]);
  const encoder = GIFEncoder();
  const delay = Math.round(1000 / framesPerSecond);
  let previous = null;
  for (const { data, width, height } of frames) {
    const index = applyPalette(wholeBuffer(data), colours);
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

/** gifenc reads `data.buffer` from its start, so a view into a larger buffer, as pngjs gives, is copied. */
function wholeBuffer(data) {
  return data.byteOffset === 0 && data.byteLength === data.buffer.byteLength ? data : new Uint8Array(data);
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
      sample[at++] = data[i];
      sample[at++] = data[i + 1];
      sample[at++] = data[i + 2];
      sample[at++] = data[i + 3];
    }
  }
  return sample;
}

/** An area average, so a downscaled line of text keeps its weight instead of dropping pixels. */
export function scaleToWidth(frame, targetWidth) {
  const { data, width, height } = frame;
  if (width <= targetWidth) return frame;
  const scale = width / targetWidth;
  const targetHeight = Math.round(height / scale);
  const columns = spans(width, targetWidth, scale);
  const rows = spans(height, targetHeight, scale);
  const out = new Uint8Array(targetWidth * targetHeight * 4);
  for (let y = 0; y < targetHeight; y++) {
    const [y0, y1] = rows[y];
    for (let x = 0; x < targetWidth; x++) {
      const [x0, x1] = columns[x];
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let i = (sy * width + x0) * 4, end = (sy * width + x1) * 4; i < end; i += 4) {
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          a += data[i + 3];
        }
      }
      const count = (y1 - y0) * (x1 - x0);
      const o = (y * targetWidth + x) * 4;
      out[o] = Math.round(r / count);
      out[o + 1] = Math.round(g / count);
      out[o + 2] = Math.round(b / count);
      out[o + 3] = Math.round(a / count);
    }
  }
  return { data: out, width: targetWidth, height: targetHeight };
}

/** The source range `[start, end)` that each of `count` target cells averages. */
function spans(size, count, scale) {
  return Array.from({ length: count }, (_, t) => {
    const start = Math.floor(t * scale);
    return [start, Math.min(size, Math.max(start + 1, Math.floor((t + 1) * scale)))];
  });
}
