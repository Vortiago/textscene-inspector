import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

/** Runs `body` in one invocation and returns the eight floats it writes to `result.values`. */
export function floatResultsOf(body: string): number[] {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Results { float values[8]; } result;
${body}
`;
  const { program, refusal } = compileComputeStage({ path: 'floatResults.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(32) }],
  });
  return [...new Float32Array((bindings[0] as { buffer: ArrayBuffer }).buffer)];
}
