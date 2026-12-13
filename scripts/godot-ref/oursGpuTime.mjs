import { checkSaturation } from '../../packages/textscene-core/src/r3f/frameProfile/saturation.ts';
import { PRINTED_PASS_MIN_MS, spreadLine } from './gpuTime.mjs';

/** Read the optional count after --saturate in a preview GPU benchmark. */
export function saturationArg(value) {
  if (value == null || (!/^[+-]?[\d.]+$/.test(value) && !['NaN', 'Infinity'].includes(value))) return true;
  const count = Number(value);
  checkSaturation(count, '--saturate');
  return count;
}

/** The frame's spread and each step's mean, the dearest first. A step with no GPU result yet is left out. */
export function formatOursGpuTime({
  device,
  gpuSpread,
  timings,
  mode,
  frames,
  displayTicks,
  framesPerDisplayFrame,
}) {
  if (!gpuSpread)
    throw new Error(`expected GPU times from the previewer, got none: ${missingTimeReason(timings)}`);
  const steps = timings.steps
    .filter((step) => (step.gpuMs ?? 0) > PRINTED_PASS_MIN_MS)
    .sort((a, b) => b.gpuMs - a.gpuMs);
  return [
    `Our GPU time on ${device.gpu ?? 'an unnamed GPU'}, ${device.canvas.width} x ${device.canvas.height}`,
    ...(mode ? [recordingLine(mode, frames, displayTicks, timings, framesPerDisplayFrame)] : []),
    spreadLine('frame', gpuSpread),
    ...steps.map((step) => `  ${step.step}: mean ${step.gpuMs.toFixed(2)} ms`),
  ].join('\n');
}

function recordingLine(mode, frames, ticks, timings, count) {
  const { gpuSamples, gpuBusyShare } = timings;
  const samples = gpuSamples === 1 ? '1 GPU sample' : `${gpuSamples} GPU samples`;
  const busy = gpuBusyShare == null ? 'busy share unavailable' : `${(gpuBusyShare * 100).toFixed(1)}% busy`;
  const display = ticks === 1 ? '1 display tick' : `${ticks} display ticks`;
  const rate = count > 1 ? ` at up to ${count} frames per tick` : '';
  return `  ${mode}, ${frames} frames in ${display}${rate}, ${samples}, ${busy}${outstanding(timings)}`;
}

function outstanding({ gpuPending, gpuDropped }) {
  if (gpuPending == null || gpuDropped == null) return '';
  return `, ${gpuPending} pending, ${gpuDropped} dropped`;
}

function missingTimeReason(timings) {
  return timings.hasGpuTimer
    ? 'no timer result arrived' + outstanding(timings)
    : 'the context offers no timer query';
}
