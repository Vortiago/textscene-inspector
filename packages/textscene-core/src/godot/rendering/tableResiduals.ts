/**
 * A lossless form of a baked texel table that gzip packs well. Each word, an integer bit pattern,
 * becomes its difference from a prediction: a smooth table leaves small residuals, which gzip packs
 * about three times tighter than base64 of the words. The generators write it, and the readers of
 * the DFG and LTC tables read it.
 */

/** How the words lie: `channels` words per texel, `width` texels per row. */
export interface TableShape {
  width: number;
  channels: number;
}

/** Word `at` of one channel's plane in `words`, which holds `channels` words per texel. */
function wordAt(words: ArrayLike<number>, { channels }: TableShape, channel: number, at: number): number {
  return words[at * channels + channel]!;
}

/**
 * The prediction for word `at` of a channel's plane, which `wordAt` reads in row order: the line
 * through the two words before it in its row, the one word before it, or at a row start the word
 * above it.
 * @perFrame
 */
function predicted(words: ArrayLike<number>, shape: TableShape, channel: number, at: number): number {
  const x = at % shape.width;
  if (x === 0) return at >= shape.width ? wordAt(words, shape, channel, at - shape.width) : 0;
  if (x === 1) return wordAt(words, shape, channel, at - 1);
  return 2 * wordAt(words, shape, channel, at - 1) - wordAt(words, shape, channel, at - 2);
}

/** The residuals of `words`, interleaved per texel: one plane per channel, each in row order. */
export function toResiduals(words: ArrayLike<number>, shape: TableShape): number[] {
  const residuals: number[] = [];
  const texels = words.length / shape.channels;
  for (let channel = 0; channel < shape.channels; channel += 1) {
    for (let at = 0; at < texels; at += 1) {
      residuals.push(wordAt(words, shape, channel, at) - predicted(words, shape, channel, at));
    }
  }
  return residuals;
}

/**
 * Writes the words `toResiduals` took into `words`, interleaved per texel again, and returns it.
 * @perFrame
 */
export function fromResiduals<Words extends Uint16Array | Uint32Array>(
  residuals: readonly number[],
  shape: TableShape,
  words: Words
): Words {
  const { channels } = shape;
  const texels = residuals.length / channels;
  for (let channel = 0; channel < channels; channel += 1) {
    for (let at = 0; at < texels; at += 1) {
      words[at * channels + channel] =
        residuals[channel * texels + at]! + predicted(words, shape, channel, at);
    }
  }
  return words;
}
