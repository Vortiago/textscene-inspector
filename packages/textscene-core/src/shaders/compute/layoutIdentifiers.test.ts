import { describe, expect, it } from 'vitest';
import { compileComputeStage } from './compileCompute.js';
import { LAYOUT_IDENTIFIERS } from './computeProgram.js';

const UNRECOGNISED = 'unrecognized layout identifier';

function refusalOf(identifier: string): string {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(${identifier} = 0) uniform Block { float x; } block;
void main() {}
`;
  return compileComputeStage({ path: 'shader.glsl', text }).refusal?.message ?? '';
}

describe('the layout identifiers of a compute stage', () => {
  it.each([...LAYOUT_IDENTIFIERS])('%s is one glslang reads', (identifier) => {
    expect(refusalOf(identifier)).not.toContain(UNRECOGNISED);
  });

  it('refuses a name that glslang does not read, as Godot 4.6.3 records for an image format', () => {
    expect(refusalOf('made_up_format')).toContain(UNRECOGNISED);
  });
});
