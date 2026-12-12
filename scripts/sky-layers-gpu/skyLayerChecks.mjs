/**
 * What the sky layer gate requires of the baked layers, judged from the range of each layer's mip
 * that `page.mjs` reads back. Each check returns its first failure, or nothing when the layers pass.
 */

/** A half float holds 11 significant bits, so each pass that rounds may move a value this much. */
const HALF_FLOAT_STEP = 2 ** -11;

/** The downsamples of the chain a filtered layer reads: at most six, as Godot drops two mips. */
const CHAIN_DOWNSAMPLES = 6;

/**
 * How far mip `mip` of layer `layer` may stray from the sky, a step for each pass that wrote it:
 * the octmap, then for a filtered layer the chain and the filter, then each of the layer's own
 * downsamples to that mip.
 */
export function halfFloatTolerance(layer, mip) {
  const filterSteps = layer === 0 ? 0 : CHAIN_DOWNSAMPLES + 1;
  return (1 + filterSteps + mip) * HALF_FLOAT_STEP;
}

/** A sky of one colour filters to that colour, as every filter's weights sum to one. */
export function uniformSkyFailure(name, ranges, radiance) {
  for (const { layer, mip, min, max, nonFinite } of ranges) {
    const at = `${name}, layer ${layer} mip ${mip}`;
    if (nonFinite > 0) return `${at}: expected finite values, found ${nonFinite} that are not`;
    const tolerance = halfFloatTolerance(layer, mip);
    for (let channel = 0; channel < 3; channel += 1) {
      const expected = radiance[channel];
      const found = [min[channel], max[channel]].find(
        (value) => Math.abs(value - expected) > expected * tolerance
      );
      if (found !== undefined)
        return `${at}: expected channel ${channel} at ${expected} in every texel, found ${found}`;
    }
  }
  return undefined;
}

/** No layer is darker than black, though the fast filter weighs some taps below zero. */
export function negativeFailure(name, ranges) {
  for (const { layer, mip, min, nonFinite } of ranges) {
    const at = `${name}, layer ${layer} mip ${mip}`;
    if (nonFinite > 0) return `${at}: expected finite values, found ${nonFinite} that are not`;
    const darkest = Math.min(...min);
    if (darkest < 0) return `${at}: expected no channel below 0, found ${darkest}`;
  }
  return undefined;
}

/** The squared distance between two colours. */
const squaredDistance = (a, b) => a.reduce((sum, channel, index) => sum + (channel - b[index]) ** 2, 0);

/** Each texel a mip reads on an axis, the sky's colour there and the colour opposite. */
const AXES = [
  { texel: 'up', axis: '+Y', colour: 'top', opposite: 'bottom' },
  { texel: 'down', axis: '-Y', colour: 'bottom', opposite: 'top' },
  { texel: 'right', axis: '+X', colour: 'right', opposite: 'left' },
  { texel: 'left', axis: '-X', colour: 'left', opposite: 'right' },
];

/** Each mip keeps the texel on each axis nearer the sky's colour there than the colour opposite. */
export function orientationFailure(name, texels, colours) {
  for (const texel of texels)
    for (const { texel: side, axis, colour, opposite } of AXES)
      if (squaredDistance(texel[side], colours[colour]) >= squaredDistance(texel[side], colours[opposite]))
        return `${name}, layer ${texel.layer} mip ${texel.mip}: expected ${axis} nearer ${colours[colour]}, found ${texel[side]}`;
  return undefined;
}

/** A copy of a radiance mip holds its rows top row first, each texel as the mip holds it. */
export function radianceMipFailure(name, { size, layer, copy }) {
  const texelOf = (pixels, row, column) =>
    pixels.slice((row * size + column) * 4, (row * size + column + 1) * 4);
  for (let row = 0; row < size; row += 1)
    for (let column = 0; column < size; column += 1) {
      const expected = texelOf(layer, size - 1 - row, column);
      const found = texelOf(copy, row, column);
      if (found.some((channel, index) => channel !== expected[index]))
        return `${name}, texel ${column} of row ${row}: expected ${expected}, found ${found}`;
    }
  return undefined;
}

/** Every failure of the gate's bakes. */
export function skyLayerFailures(samples) {
  return [
    uniformSkyFailure('uniform sky, importance filter', samples.uniformImportance, samples.uniformRadiance),
    uniformSkyFailure('uniform sky, fast filter', samples.uniformFast, samples.uniformRadiance),
    negativeFailure('high-contrast sky, fast filter', samples.highContrastFast),
    orientationFailure(
      'axis-colour sky, importance filter',
      samples.axisColourImportance,
      samples.axisColours
    ),
    orientationFailure('axis-colour sky, fast filter', samples.axisColourFast, samples.axisColours),
    orientationFailure(
      'axis-colour probe, importance filter',
      samples.axisColourProbeImportance,
      samples.axisColours
    ),
    orientationFailure('axis-colour probe, fast filter', samples.axisColourProbeFast, samples.axisColours),
    radianceMipFailure('radiance mip 1 copy', samples.radianceMip),
  ].filter((failure) => failure !== undefined);
}
