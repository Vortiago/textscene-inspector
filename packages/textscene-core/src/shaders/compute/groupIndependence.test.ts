import { describe, expect, it } from 'vitest';
import { compileComputeStage } from './compileCompute.js';
import { hasCrossGroupAtomics } from './groupIndependence.js';

const BUFFER = 'layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;\n';
const IMAGE = 'layout(set = 0, binding = 1, r32ui) uniform uimage2D counts;\n';

function programOf(body: string) {
  const text = `#version 450\nlayout(local_size_x = 4) in;\n${BUFFER}${IMAGE}shared uint total;\n${body}`;
  const { program, refusal } = compileComputeStage({ path: 'shader.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program;
}

describe('hasCrossGroupAtomics', () => {
  it('finds none in plain writes and shared atomics', () => {
    const program = programOf('void main() { atomicAdd(total, 1u); result.values[0] = total; }\n');
    expect(hasCrossGroupAtomics(program)).toBe(false);
  });

  it('finds an atomic on a buffer', () => {
    const program = programOf('void main() { atomicAdd(result.values[0], 1u); }\n');
    expect(hasCrossGroupAtomics(program)).toBe(true);
  });

  it('finds an atomic on an image', () => {
    const program = programOf('void main() { imageAtomicAdd(counts, ivec2(0), 1u); }\n');
    expect(hasCrossGroupAtomics(program)).toBe(true);
  });

  it('finds an atomic in a called function', () => {
    const program = programOf('void bump() { atomicOr(result.values[1], 2u); }\nvoid main() { bump(); }\n');
    expect(hasCrossGroupAtomics(program)).toBe(true);
  });

  it("finds an atomic on a buffer in a global's initialiser", () => {
    const program = programOf(
      'uint ticket = atomicAdd(result.values[0], 1u);\nvoid main() { result.values[1] = ticket; }\n'
    );
    expect(hasCrossGroupAtomics(program)).toBe(true);
  });

  it('finds an atomic on an image parameter named as a shared variable', () => {
    const program = programOf(
      'uint next(uimage2D total) { return imageAtomicAdd(total, ivec2(0), 1u); }\n' +
        'void main() { result.values[0] = next(counts); }\n'
    );
    expect(hasCrossGroupAtomics(program)).toBe(true);
  });
});
