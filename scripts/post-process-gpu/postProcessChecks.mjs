import { glowLevel } from './glowReference.mjs';
import { reduceLuminance } from './luminanceReference.mjs';

/** Bilinear weights and 32-bit sums round differently on the GPU, so a texel may stray this much. */
const RELATIVE_TOLERANCE = 1e-3;

function firstMismatch(name, found, expected, width, lanes = 4) {
  for (let at = 0; at < expected.length; at += 1) {
    const difference = Math.abs(found[at] - expected[at]);
    if (difference > RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected[at]))) {
      const texel = Math.floor(at / lanes);
      return `${name}: expected ${expected[at]} at texel (${texel % width}, ${Math.floor(texel / width)}) lane ${at % lanes}, found ${found[at]}`;
    }
  }
  return undefined;
}

export function postProcessFailures(samples) {
  const failures = [];
  for (const count of [2, 4, 8]) {
    const result = samples.resolves.find((resolve) => resolve.samples === count);
    if (!result || new Set(result.rows.map(([, winner]) => winner)).size !== count)
      failures.push(`resolve ${count}x needs a row for each winning sample`);
    else failures.push(...resolveFailures(result));
  }
  for (const name of ['glowFirst', 'glowLater']) {
    const { source, size, strength, firstPass, pixels } = samples[name];
    const failure = firstMismatch(name, pixels, glowLevel(source, size, { strength, firstPass }), size[0]);
    if (failure) failures.push(failure);
  }
  return [...failures, ...luminanceFailures(samples.luminance)];
}

function resolveFailures({ rows, samples, normals, depths }) {
  const failures = [];
  rows.forEach(([values, winner], row) => {
    const normal = normals.slice(4 * row, 4 * row + 4);
    const expected = [winner + 1, row + 1, samples, 240 - winner];
    const depth = depths[4 * row];
    if (depth !== values[winner] / 16 || expected.some((lane, i) => normal[i] !== lane))
      failures.push(
        `resolve ${samples}x [${values}]: expected sample ${winner} at depth ${values[winner]}/16 with [${expected}], found ${depth} with [${normal}]`
      );
  });
  return failures;
}

/** Each level of each frame of the chain, the second frame adapting from the first's luminance. */
function luminanceFailures({ frames, adaption, levels }) {
  const failures = [];
  let previous = 0;
  frames.forEach(({ image, isSet }, frame) => {
    const expected = reduceLuminance(image, previous, { ...adaption, isSet });
    expected.forEach(({ width, values }, index) => {
      const failure = firstMismatch(
        `luminance frame ${frame} level ${index}`,
        levels[frame][index],
        values,
        width,
        1
      );
      if (failure) failures.push(failure);
    });
    previous = expected.at(-1).values[0];
  });
  return failures;
}
