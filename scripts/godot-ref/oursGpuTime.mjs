import { PRINTED_PASS_MIN_MS, spreadLine } from './gpuTime.mjs';

/** The frame's spread and each step's mean, the dearest first. A step with no GPU result yet is left out. */
export function formatOursGpuTime({ device, gpuSpread, timings }) {
  if (!gpuSpread)
    throw new Error(`expected GPU times from the previewer, got none: ${missingTimeReason(timings)}`);
  const steps = timings.steps
    .filter((step) => (step.gpuMs ?? 0) > PRINTED_PASS_MIN_MS)
    .sort((a, b) => b.gpuMs - a.gpuMs);
  return [
    `Our GPU time on ${device.gpu ?? 'an unnamed GPU'}, ${device.canvas.width} x ${device.canvas.height}`,
    spreadLine('frame', gpuSpread),
    ...steps.map((step) => `  ${step.step}: mean ${step.gpuMs.toFixed(2)} ms`),
  ].join('\n');
}

function missingTimeReason(timings) {
  return timings.hasGpuTimer ? 'no timer result arrived' : 'the context offers no timer query';
}
