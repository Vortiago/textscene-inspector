import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from '../parseTemplate.js';
import { preprocess } from '../preprocess.js';
import { printTemplateStage } from '../printTemplate.js';
import { variantLines } from '../variant.js';
import { ownTemplateStage } from '../link.js';
import { computePasses } from './computePasses.js';
import { emitComputePass } from './emitComputePass.js';

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

/** A compute stage that stores at its own texel and adds into `counter.sum` on every third column. */
function stageOf(main: string) {
  const text = [
    'layout(local_size_x = 8, local_size_y = 8, local_size_z = 1) in;',
    'layout(rgba8) uniform restrict writeonly image2D dest_image;',
    'layout(set = 2, binding = 0, std430) buffer Counter { uint sum; } counter;',
    `void main() {\nivec2 ssC = ivec2(gl_GlobalInvocationID.xy);\n${main}\n}`,
  ].join('\n');
  const lines = text.split('\n').map((line, index) => ({ text: line, file: 't.glsl', line: index + 1 }));
  return parseTemplateStage('compute', preprocess(variantLines(lines, NO_DEFINES)));
}

const mainText = (stage: ReturnType<typeof stageOf>) => printTemplateStage(stage).split('void main()')[1]!;

describe('computePasses on a stage that adds into a buffer member', () => {
  const summing = stageOf(
    'imageStore(dest_image, ssC, vec4(0.5));\nif (ssC.x % 3 == 0) {\natomicAdd(counter.sum, 7u);\n}'
  );

  it('draws the image at its own texels, then the adds of each invocation at its texel', () => {
    expect(computePasses(summing).map((pass) => pass.target)).toEqual([
      { kind: 'image', name: 'dest_image' },
      { kind: 'image', name: 'compute_sum_counter_sum' },
    ]);
  });

  it("totals the invocation's adds under their condition, and stores the total at its own texel", () => {
    const sum = mainText(computePasses(summing)[1]!.stage);
    expect(sum).not.toMatch(/atomicAdd|dest_image/);
    expect(sum).toMatch(/(\w*sum\w*) = \(\1 \+ float\(7u\)\)/);
    expect(sum).toMatch(/% 3/);
  });

  it('draws only the adds for a stage that stores no image', () => {
    const onlySum = stageOf('atomicAdd(counter.sum, uint(ssC.x));');
    expect(computePasses(onlySum).map((pass) => pass.target)).toEqual([
      { kind: 'image', name: 'compute_sum_counter_sum' },
    ]);
  });

  it('refuses an add whose result the stage reads, which a sum of texels cannot give', () => {
    const reading = stageOf(
      'uint before = atomicAdd(counter.sum, 1u);\nimageStore(dest_image, ssC, vec4(before));'
    );
    expect(() => computePasses(reading)).toThrow(/result of atomicAdd/);
  });
});

describe('emitComputePass of a stage that reads a summed buffer', () => {
  const adaptive = computePasses(
    ownTemplateStage('effects/ssao.glsl', 'compute', '\n#define ADAPTIVE\n')
  )[0]!;

  it("reads each member from its total's texture, which the dispatch binds by name", () => {
    const draw = emitComputePass(adaptive, undefined, { summed: new Set(['counter']) });
    expect(draw.textures.has('compute_sum_counter_sum')).toBe(true);
  });

  it('reads the buffer from its rows when no dispatch sums it', () => {
    const draw = emitComputePass(adaptive);
    expect([draw.textures.has('compute_sum_counter_sum'), draw.buffers.has('counter')]).toEqual([
      false,
      true,
    ]);
  });
});
