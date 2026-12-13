import { PRINTED_PASS_MIN_MS, spreadLine } from './gpuTime.mjs';

/** The frame's spread and each step's mean, the dearest first. A step with no GPU result yet is left out. */
export function formatOursGpuTime({ device, gpuSpread, timings, mode, frames, displayTicks }) {
  if (!gpuSpread)
    throw new Error(`expected GPU times from the previewer, got none: ${missingTimeReason(timings)}`);
  const steps = timings.steps
    .filter((step) => (step.gpuMs ?? 0) > PRINTED_PASS_MIN_MS)
    .sort((a, b) => b.gpuMs - a.gpuMs);
  return [
    `Our GPU time on ${device.gpu ?? 'an unnamed GPU'}, ${device.canvas.width} x ${device.canvas.height}`,
    ...(mode ? [recordingLine(mode, frames, displayTicks, timings)] : []),
    spreadLine('frame', gpuSpread),
    ...steps.map((step) => `  ${step.step}: mean ${step.gpuMs.toFixed(2)} ms`),
  ].join('\n');
}

function recordingLine(mode, frames, ticks, timings) {
  const { gpuSamples, gpuBusyShare } = timings;
  const samples = gpuSamples === 1 ? '1 GPU sample' : `${gpuSamples} GPU samples`;
  const busy = gpuBusyShare == null ? 'busy share unavailable' : `${(gpuBusyShare * 100).toFixed(1)}% busy`;
  const display = ticks === 1 ? '1 display tick' : `${ticks} display ticks`;
  return `  ${mode}, ${frames} frames in ${display}, ${samples}, ${busy}${outstanding(timings)}`;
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
