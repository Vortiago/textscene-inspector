import { BAR_INK_FLOOR, CUBE_INK_FLOOR, inkFailures } from './inkFailures.mjs';

/** The cube at half scale draws about 2,100 fewer pixels in the 3D mode, beside its grid and sky. */
export const SHRUNK_INK_DROP = 1000;

function modeFailures(mode, { ink, canvases, isReplacedContextLost }, inkFloor) {
  return [
    ...inkFailures(mode, ink, inkFloor),
    ...(canvases === 1 ? [] : [`${mode}: expected one canvas in the element, got ${canvases}`]),
    ...(isReplacedContextLost
      ? []
      : [`${mode}: expected the replaced canvas to lose its context, got it live`]),
  ];
}

/** A hidden view draws the frames that settle a write, and showing it again draws nothing new. */
function hiddenWriteFailures({ before, hidden, shown }) {
  return [
    ...(hidden <= before - SHRUNK_INK_DROP
      ? []
      : [
          `a write while hidden: expected at most ${before - SHRUNK_INK_DROP} drawn pixels once it settles, got ${hidden}`,
        ]),
    ...(shown === hidden
      ? []
      : [`a write while hidden: expected the shown view to keep its ${hidden} drawn pixels, got ${shown}`]),
  ];
}

function freshMountFailures(changedFromFreshMount) {
  return Object.entries(changedFromFreshMount)
    .filter(([, changed]) => changed !== 0)
    .map(
      ([mode, changed]) =>
        `${mode} after a switch: expected the frame of a fresh mount, got ${changed} changed pixels`
    );
}

function captureFailures(capturedVsShown) {
  return Object.entries(capturedVsShown).flatMap(([mode, delta]) => {
    if (delta.changedPixels === 0) return [];
    const found =
      delta.changedPixels === undefined
        ? `a ${delta.actual.width} x ${delta.actual.height} PNG for a ${delta.expected.width} x ${delta.expected.height} view`
        : `${delta.changedPixels} changed pixels, at most ${delta.maxChannelDelta}/255`;
    return [`captureImage in ${mode}: expected the pixels the view shows, got ${found}`];
  });
}

/** One line per failed check of the switched view, or none. */
export function switchFailures({ results, errors }) {
  return [
    ...inkFailures('In-game', results.inGameInk, CUBE_INK_FLOOR),
    ...(typeof results.hiddenCapture === 'number' && results.hiddenCapture > 0
      ? []
      : [`captureImage while hidden: expected a PNG, got ${results.hiddenCapture}`]),
    ...modeFailures('3D', results.modes['3D'], CUBE_INK_FLOOR),
    ...modeFailures('2D', results.modes['2D'], BAR_INK_FLOOR),
    ...modeFailures('In-game again', results.modes['in-game'], CUBE_INK_FLOOR),
    ...freshMountFailures(results.changedFromFreshMount),
    ...captureFailures(results.capturedVsShown),
    ...(results.changedFromFirstInGame > 0
      ? []
      : [
          'a write before a switch: expected the In-game frame after the switches to differ from the first, got the same',
        ]),
    ...hiddenWriteFailures(results.hiddenWrite),
    ...errors.map((message) => `page error: ${message}`),
  ].map((failure) => `update: ${failure}`);
}
