import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';
import type { ComputeImage } from '../dispatchTypes.js';

const FORMAT = 'DATA_FORMAT_R32_SFLOAT';

/** A 2x1 image of 4 samples: texel 0 holds 1, 2, 3, 4 and texel 1 holds 5, 6, 7, 8, one after the other. */
const source: ComputeImage = {
  width: 2,
  height: 1,
  format: FORMAT,
  samples: 4,
  bytes: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer,
};

function run(declaration: string, body: string, image: ComputeImage = source) {
  const text = `#version 450
layout(local_size_x = 1) in;
${declaration}
layout(set = 1, binding = 0, std430) buffer Results { float values[4]; } result;
void main() {
${body}
}
`;
  const { program, refusal } = compileComputeStage({ path: 'multisample.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings, invalidAccesses } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [
      { set: 0, binding: 0, image },
      { set: 1, binding: 0, buffer: new ArrayBuffer(16) },
    ],
  });
  return { values: [...new Float32Array(bindings[1]!.buffer!)], invalidAccesses };
}

const SAMPLER = 'layout(set = 0, binding = 0) uniform sampler2DMS source;';

describe('a multisample texture on the CPU path', () => {
  it('reads the sample of a texel from the values stored one after the other', () => {
    const { values } = run(
      SAMPLER,
      `result.values[0] = texelFetch(source, ivec2(0, 0), 0).r;
  result.values[1] = texelFetch(source, ivec2(0, 0), 3).r;
  result.values[2] = texelFetch(source, ivec2(1, 0), 1).r;
  result.values[3] = texelFetch(source, ivec2(1, 0), 3).r;`
    );
    expect(values).toEqual([1, 4, 6, 8]);
  });

  it('reads zero and counts an access for a sample index past the sample count', () => {
    const { values, invalidAccesses } = run(
      SAMPLER,
      'result.values[0] = texelFetch(source, ivec2(0, 0), 4).r;'
    );
    expect([values[0], invalidAccesses]).toEqual([0, 1]);
  });

  it('reads zero and counts an access for a texel outside the image', () => {
    const { values, invalidAccesses } = run(
      SAMPLER,
      'result.values[0] = texelFetch(source, ivec2(2, 0), 0).r;'
    );
    expect([values[0], invalidAccesses]).toEqual([0, 1]);
  });

  it('reports the size and the sample count', () => {
    const { values } = run(
      SAMPLER,
      `ivec2 size = textureSize(source);
  result.values[0] = float(size.x);
  result.values[1] = float(size.y);
  result.values[2] = float(textureSamples(source));`
    );
    expect(values.slice(0, 3)).toEqual([2, 1, 4]);
  });

  it('reads a texture that a sampler does not pair, as texture2DMS', () => {
    const { values } = run(
      'layout(set = 0, binding = 0) uniform texture2DMS source;',
      `result.values[0] = texelFetch(source, ivec2(1, 0), 2).r;
  result.values[1] = float(textureSamples(source));`
    );
    expect(values.slice(0, 2)).toEqual([7, 4]);
  });

  it('reads an integer multisample texture', () => {
    const { values } = run(
      'layout(set = 0, binding = 0) uniform usampler2DMS source;',
      'result.values[0] = float(texelFetch(source, ivec2(0, 0), 1).r);',
      {
        ...source,
        format: 'DATA_FORMAT_R32_UINT',
        bytes: new Uint32Array([9, 10, 11, 12, 0, 0, 0, 0]).buffer,
      }
    );
    expect(values[0]).toBe(10);
  });

  it('reads a depth texture, whose depth is its red channel', () => {
    const { values } = run(SAMPLER, 'result.values[0] = texelFetch(source, ivec2(1, 0), 3).r;', {
      ...source,
      format: 'DATA_FORMAT_D32_SFLOAT',
    });
    expect(values[0]).toBe(8);
  });

  describe('as layers', () => {
    /** 2x1 texels, 2 layers, 2 samples: the values 1 to 8 in layer, texel and sample order. */
    const layers: ComputeImage = {
      width: 2,
      height: 1,
      depth: 2,
      format: FORMAT,
      samples: 2,
      bytes: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer,
    };
    const ARRAY = 'layout(set = 0, binding = 0) uniform sampler2DMSArray source;';

    it('reads the sample of a texel in a layer', () => {
      const { values } = run(
        ARRAY,
        `result.values[0] = texelFetch(source, ivec3(0, 0, 0), 1).r;
  result.values[1] = texelFetch(source, ivec3(1, 0, 0), 0).r;
  result.values[2] = texelFetch(source, ivec3(0, 0, 1), 1).r;
  result.values[3] = texelFetch(source, ivec3(1, 0, 1), 1).r;`,
        layers
      );
      expect(values).toEqual([2, 3, 6, 8]);
    });

    it('reads zero and counts an access for a layer past the last', () => {
      const { values, invalidAccesses } = run(
        ARRAY,
        'result.values[0] = texelFetch(source, ivec3(0, 0, 2), 0).r;',
        layers
      );
      expect([values[0], invalidAccesses]).toEqual([0, 1]);
    });

    it('reports the size with the layer count, and the sample count', () => {
      const { values } = run(
        ARRAY,
        `ivec3 size = textureSize(source);
  result.values[0] = float(size.x);
  result.values[1] = float(size.y);
  result.values[2] = float(size.z);
  result.values[3] = float(textureSamples(source));`,
        layers
      );
      expect(values).toEqual([2, 1, 2, 2]);
    });

    it('reads an unsigned layered texture apart from its sampler', () => {
      const { values } = run(
        'layout(set = 0, binding = 0) uniform utexture2DMSArray source;',
        'result.values[0] = float(texelFetch(source, ivec3(1, 0, 1), 0).r);',
        { ...layers, format: 'DATA_FORMAT_R32_UINT', bytes: new Uint32Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer }
      );
      expect(values[0]).toBe(7);
    });
  });
});
