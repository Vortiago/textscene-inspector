import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from '../parseTemplate.js';
import { preprocess } from '../preprocess.js';
import { printTemplateStage } from '../printTemplate.js';
import { variantLines } from '../variant.js';
import { computePasses } from './computePasses.js';

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

/** A compute stage over two `r32ui` 3D images and a float one, addressed from `params.corner`. */
function stageOf(main: string) {
  const text = [
    'layout(local_size_x = 4, local_size_y = 4, local_size_z = 4) in;',
    'layout(push_constant, std430) uniform Params { ivec3 corner; uint pad; } params;',
    'layout(r32ui) uniform volatile uimage3D density;',
    'layout(r32ui) uniform volatile uimage3D light;',
    'layout(rgba16f) uniform restrict writeonly image3D medium;',
    `void main() {\nivec3 pos = ivec3(gl_GlobalInvocationID.xyz) + params.corner;\n${main}\n}`,
  ].join('\n');
  const lines = text.split('\n').map((line, index) => ({ text: line, file: 't.glsl', line: index + 1 }));
  return parseTemplateStage('compute', preprocess(variantLines(lines, NO_DEFINES)));
}

const mainText = (stage: ReturnType<typeof stageOf>) => printTemplateStage(stage).split('void main()')[1]!;

describe('computePasses on a stage that adds into its own texel', () => {
  const adding = stageOf(
    'imageAtomicAdd(density, pos, 3u);\nuint before = imageAtomicAdd(light, pos, 5u);\nif (before > 7u) {\nimageAtomicOr(light, pos, 1u);\n}'
  );

  it('draws one pass that holds both r32ui images as lanes of one texel', () => {
    expect(computePasses(adding).map((pass) => pass.target)).toEqual([
      { kind: 'texel', images: ['density', 'light'] },
    ]);
  });

  it('keeps no image call, which WebGL 2 lacks', () => {
    expect(mainText(computePasses(adding)[0]!.stage)).not.toMatch(/image(Atomic|Load|Store)/);
  });

  it('reads each image once from the texture of its lanes before the pass', () => {
    const text = mainText(computePasses(adding)[0]!.stage);
    expect(text.match(/texelFetch\(compute_before/g)).toHaveLength(1);
  });

  it('leaves the held lanes of the texel in compute_texel_value', () => {
    expect(mainText(computePasses(adding)[0]!.stage)).toMatch(
      /compute_texel_value = uvec4\(compute_held_density\.x, compute_held_light\.x, 0u, 0u\)/
    );
  });

  it('runs the invocation of the texel, its id the texel less the offset of its address', () => {
    expect(mainText(computePasses(adding)[0]!.stage)).toContain(
      'uvec3 compute_invocation = uvec3((compute_own_texel - params.corner));'
    );
  });

  it('refuses a float image, which no lane holds', () => {
    const storing = stageOf('imageStore(medium, pos, vec4(1.0));\nimageAtomicAdd(density, pos, 1u);');
    expect(() => computePasses(storing)).toThrow(
      'expected every image of a texel pass to be r32ui, found medium'
    );
  });

  it('refuses an atomic at a texel other than the invocation’s own', () => {
    const elsewhere = stageOf(
      'imageAtomicAdd(density, pos, 1u);\nimageAtomicAdd(density, pos + ivec3(1), 1u);'
    );
    expect(() => computePasses(elsewhere)).toThrow(
      "expected every imageAtomicAdd of density at the invocation's texel pos, found (pos + ivec3(1))"
    );
  });
});

describe('computePasses on a stage that reads the lanes a texel pass adds into', () => {
  const reading = stageOf(
    'uint added = imageLoad(light, pos).x;\nimageStore(medium, pos, vec4(float(added)));'
  );

  it('reads an r32ui image from its lane of the texel pass atlas, as the pass holds it', () => {
    const text = mainText(computePasses(reading)[0]!.stage);
    expect(text).toContain('texelFetch(compute_lane_images');
    expect(text).toMatch(/\)\.y, 0u, 0u, 1u\)/);
    expect(text).not.toContain('imageLoad');
  });
});
