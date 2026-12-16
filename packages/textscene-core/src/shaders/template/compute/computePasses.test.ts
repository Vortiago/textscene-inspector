import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from '../parseTemplate.js';
import { preprocess } from '../preprocess.js';
import { printTemplateStage } from '../printTemplate.js';
import { variantLines } from '../variant.js';
import { colorCountOf, computePasses, type ComputeTarget } from './computePasses.js';
import { withHeldMembers } from './heldMembers.js';
import { ownTemplateStage } from '../link.js';

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

/** The compute stage of `text`, which declares two images and a `main`. */
function stageOf(main: string, globals = '') {
  const text = [
    'layout(local_size_x = 8, local_size_y = 8) in;',
    'layout(rgba16f) uniform restrict writeonly image2D first;',
    'layout(rgba16f) uniform restrict writeonly image2D second;',
    globals,
    `void main() {\n${main}\n}`,
  ].join('\n');
  const lines = text.split('\n').map((line, index) => ({ text: line, file: 't.glsl', line: index + 1 }));
  return parseTemplateStage('compute', preprocess(variantLines(lines, NO_DEFINES)));
}

const mainText = (stage: ReturnType<typeof stageOf>) => printTemplateStage(stage).split('void main()')[1]!;

describe('computePasses', () => {
  it('plans many stores at a local address in a time that grows with the stores, not their square', () => {
    const stores = 'imageStore(first, p, vec4(1.0));\n'.repeat(3000);
    const main = `ivec2 p = ivec2(gl_GlobalInvocationID.xy);\n${stores}`;
    const [pass] = computePasses(stageOf(main));
    expect(pass!.target.kind).toBe('image');
  });

  it("bounds the entries of every phase's writer table together, however large the array", () => {
    const phase = 'cache[gl_LocalInvocationIndex] = 1.0;\nbarrier();\n';
    const main = `${phase.repeat(16)}imageStore(first, ivec2(gl_GlobalInvocationID.xy), vec4(cache[0]));`;
    const passes = computePasses(stageOf(main, 'shared float cache[1000000];'));
    const entries = passes.reduce(
      (sum, { target }) => sum + ('writers' in target ? target.writers!.length : 0),
      0
    );
    expect(entries).toBeLessThanOrEqual(2 ** 22);
  });

  it('takes the last size a workgroup layout gives an axis, as glslang does', () => {
    const main = 'imageStore(first, ivec2(gl_GlobalInvocationID.xy), vec4(1.0));';
    const [pass] = computePasses(stageOf(main, 'layout(local_size_x = 1, local_size_x = 2) in;'));
    expect(pass!.groupSize).toEqual([2, 8, 1]);
  });

  it('uses a direct depth copy only when the pass rules out a vertical flip', () => {
    const stage = ownTemplateStage('effects/copy.glsl', 'compute', '#define MODE_SIMPLE_COPY_DEPTH\n');
    const kind = (flags: number) =>
      computePasses(withHeldMembers(stage, new Map([['params.flags', flags]])))[0]!.target.kind;
    expect(kind(0)).toBe('image');
    expect(kind(1 << 5)).toBe('scatter');
    expect(computePasses(stage)[0]!.target.kind).toBe('scatter');
  });

  it('draws one pass into each image the stage stores into', () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\nimageStore(first, ivec2(id), vec4(1.0));\nimageStore(second, ivec2(id), vec4(2.0));'
    );
    expect(computePasses(stage).map((pass) => pass.target)).toEqual([
      { kind: 'image', name: 'first' },
      { kind: 'image', name: 'second' },
    ]);
  });

  it('reads a loaded image as a texture at the texel', () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\nimageStore(first, ivec2(id), imageLoad(source, ivec2(id)));',
      'layout(r32f) uniform restrict readonly image2D source;'
    );
    const [pass] = computePasses(stage);
    expect(printTemplateStage(pass!.stage)).toContain('uniform sampler2D source;');
    expect(mainText(pass!.stage)).toContain('texelFetch(source, ivec2(id), 0)');
  });

  it('reads a stored image it also loads from its content before the dispatch', () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\nimageStore(color, ivec2(id), imageLoad(color, ivec2(id)) * 2.0);',
      'layout(rgba16f) uniform restrict image2D color;'
    );
    const [pass] = computePasses(stage);
    expect(pass!.target).toEqual({ kind: 'image', name: 'color' });
    expect(printTemplateStage(pass!.stage)).toContain('uniform sampler2D compute_loaded_color;');
    expect(mainText(pass!.stage)).toContain('texelFetch(compute_loaded_color, ivec2(id), 0)');
  });

  it('holds an integer store in compute_color as a vec4, which the integer target converts back', () => {
    const stage = stageOf(
      'ivec2 id = ivec2(gl_GlobalInvocationID.xy);\nimageStore(process, id, ivec4(-3, 7, 0, 0));',
      'layout(rg16i) uniform restrict writeonly iimage2D process;'
    );
    const [pass] = computePasses(stage);
    expect(mainText(pass!.stage)).toContain('(compute_color = vec4(ivec4((-3), 7, 0, 0)))');
  });

  it('rounds a store into an r16_snorm image to its 16-bit steps, which no WebGL 2 target holds', () => {
    const stage = stageOf(
      'ivec2 id = ivec2(gl_GlobalInvocationID.xy);\nimageStore(sdf, id, vec4(2.0));',
      'layout(r16_snorm) uniform restrict writeonly image2D sdf;'
    );
    const [pass] = computePasses(stage);
    expect(mainText(pass!.stage)).toContain(
      '(compute_color = (round((clamp(vec4(2.0), (-1.0), 1.0) * 32767.0)) / 32767.0))'
    );
  });

  it('rounds a store into an rgba16 image to its 16-bit steps, as SSIL keeps its light', () => {
    const stage = stageOf(
      'ivec2 id = ivec2(gl_GlobalInvocationID.xy);\nimageStore(light, id, vec4(1.0));',
      'layout(rgba16) uniform restrict writeonly image2D light;'
    );
    const [pass] = computePasses(stage);
    expect(mainText(pass!.stage)).toContain(
      '(compute_color = (round((clamp(vec4(1.0), 0.0, 1.0) * 65535.0)) / 65535.0))'
    );
  });

  it('leaves a store into an rgba8 image to the target, which holds its 8-bit steps', () => {
    const stage = stageOf(
      'ivec2 id = ivec2(gl_GlobalInvocationID.xy);\nimageStore(color, id, vec4(1.0));',
      'layout(rgba8) uniform restrict writeonly image2D color;'
    );
    const [pass] = computePasses(stage);
    expect(mainText(pass!.stage)).toContain('(compute_color = vec4(1.0))');
  });

  it("leaves a pass's stored value in compute_color and drops the stores into other images", () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\nimageStore(first, ivec2(id), vec4(1.0));\nimageStore(second, ivec2(id), vec4(2.0));'
    );
    const text = mainText(computePasses(stage)[0]!.stage);
    expect(text).toContain('(compute_color = vec4(1.0));');
    expect(text).not.toContain('imageStore');
    expect(text).not.toContain('vec4(2.0)');
  });

  it('discards a fragment whose invocation stores nothing', () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\nif (id.x < 4u) {\nimageStore(first, ivec2(id), vec4(1.0));\n}'
    );
    expect(mainText(computePasses(stage)[0]!.stage)).toMatch(/if \(!\(lowered_stored_1\)\) \{\s*discard;/);
  });

  it("draws a fragment per texel for a store at the invocation's texel moved by a uniform", () => {
    const stage = stageOf(
      'ivec2 pos = ivec2(gl_GlobalInvocationID.xy);\nimageStore(first, pos + offset, vec4(1.0));',
      'uniform ivec2 offset;'
    );
    expect(computePasses(stage).map((pass) => pass.target)).toEqual([{ kind: 'image', name: 'first' }]);
  });

  it('scatters a store moved by a function that reads the invocation, not a direct pass', () => {
    const stage = stageOf(
      'ivec2 pos = ivec2(gl_GlobalInvocationID.xy);\nimageStore(first, pos + shift(), vec4(1.0));',
      'ivec2 shift() { return ivec2(int(gl_GlobalInvocationID.x), 0); }'
    );
    expect(computePasses(stage)[0]!.target.kind).toBe('scatter');
  });

  it('scatters a store moved by a global that main writes from the invocation, not a direct pass', () => {
    const stage = stageOf(
      'held = ivec2(gl_GlobalInvocationID.xy);\nivec2 pos = ivec2(gl_GlobalInvocationID.xy);\nimageStore(first, pos + held, vec4(1.0));',
      'ivec2 held;'
    );
    expect(computePasses(stage)[0]!.target.kind).toBe('scatter');
  });

  it("gives a moved store's fragment the invocation the offset moved there, and discards one no group runs", () => {
    const stage = stageOf(
      'ivec2 pos = ivec2(gl_GlobalInvocationID.xy);\nimageStore(first, pos + offset, vec4(1.0));',
      'uniform ivec2 offset;'
    );
    const text = mainText(computePasses(stage)[0]!.stage);
    expect(text).toMatch(/ivec2 compute_invocation = \(ivec2\(compute_fragment\.xy\) - offset\);/);
    expect(text).toContain(
      'greaterThanEqual(compute_invocation, ivec2((gl_NumWorkGroups.xy * uvec2(8u, 8u))))'
    );
    expect(text).toContain(
      'uvec3 gl_GlobalInvocationID = uvec3(uvec2(compute_invocation), compute_fragment.z);'
    );
  });

  it("draws the layers of a store at the texel by its lanes in one pass, as ss_effects_downsample.glsl's", () => {
    const stage = stageOf(
      [
        'uvec2 coord = uvec2(ivec2(gl_GlobalInvocationID));',
        'imageStore(depths, ivec3(coord.x, coord.y, 0), vec4(1.0));',
        'imageStore(depths, ivec3(coord.x, coord.y, 1), vec4(2.0));',
        'coord /= 2u;',
      ].join('\n'),
      'layout(r16f) uniform restrict writeonly image2DArray depths;'
    );
    expect(computePasses(stage).map((pass) => pass.target)).toEqual([
      { kind: 'image', name: 'depths', layers: [0, 1] },
    ]);
  });

  it("keeps each layer's store in a colour of its own, as ss_effects_downsample.glsl stores every layer", () => {
    const stage = stageOf(
      [
        'ivec2 pos = ivec2(gl_GlobalInvocationID.xy);',
        'imageStore(depths, ivec3(pos, 0), vec4(1.0));',
        'imageStore(depths, ivec3(pos, 1), vec4(2.0));',
      ].join('\n'),
      'layout(r16f) uniform restrict writeonly image2DArray depths;'
    );
    const text = mainText(computePasses(stage)[0]!.stage);
    expect(text).toContain('(compute_color = vec4(1.0));');
    expect(text).toContain('(compute_color_1 = vec4(2.0));');
  });

  it('draws a layer a pass where its store runs apart from the others, as an unstored colour holds no value', () => {
    const stage = stageOf(
      [
        'ivec2 pos = ivec2(gl_GlobalInvocationID.xy);',
        'imageStore(depths, ivec3(pos, 0), vec4(1.0));',
        'if (pos.x > 2) imageStore(depths, ivec3(pos, 1), vec4(2.0));',
      ].join('\n'),
      'layout(r16f) uniform restrict writeonly image2DArray depths;'
    );
    expect(computePasses(stage).map((pass) => pass.target)).toEqual([
      { kind: 'image', name: 'depths', layer: 0 },
      { kind: 'image', name: 'depths', layer: 1 },
    ]);
  });

  it("draws a store at the invocation's 3D texel as a fragment of each layer, as volumetric_fog_process.glsl's copy", () => {
    const stage = stageOf(
      'ivec3 pos = ivec3(gl_GlobalInvocationID.xyz);\nimageStore(volume, pos, vec4(1.0));',
      'layout(rgba16f) uniform restrict writeonly image3D volume;'
    );
    const [pass, ...rest] = computePasses(stage);
    expect(rest).toEqual([]);
    expect(pass!.target).toEqual({ kind: 'image', name: 'volume', isEachLayer: true });
    expect(mainText(pass!.stage)).toContain('(compute_color = vec4(1.0));');
  });

  it("draws a store at a local's texel past an inner scope's own local of that name, as the fog's density pass", () => {
    const stage = stageOf(
      'ivec3 pos = ivec3(gl_GlobalInvocationID.xyz);\nif (pos.x > 1) {\n\tvec3 pos = vec3(2.0);\n\tpos.y = 1.0;\n}\nimageStore(volume, pos, vec4(1.0));',
      'layout(rgba16f) uniform restrict writeonly image3D volume;'
    );
    expect(computePasses(stage).map((pass) => pass.target)).toEqual([
      { kind: 'image', name: 'volume', isEachLayer: true },
    ]);
  });

  it("draws a loop's stores down the invocation's column as a fragment of each layer, as the fog's integration", () => {
    const stage = stageOf(
      'ivec3 pos = ivec3(gl_GlobalInvocationID.xy, 0);\nvec4 sum = vec4(0.0);\nfor (int i = 0; i < 4; i++) {\n\tivec3 at = pos + ivec3(0, 0, i);\n\tsum += vec4(1.0);\n\timageStore(volume, at, sum);\n}',
      'layout(rgba16f) uniform restrict writeonly image3D volume;'
    );
    const [pass, ...rest] = computePasses(stage);
    expect(rest).toEqual([]);
    expect(pass!.target).toEqual({ kind: 'image', name: 'volume', isEachLayer: true, isLayerOfStore: true });
    expect(mainText(pass!.stage)).toContain('compute_layer');
  });

  it('scatters a store into a layer the invocation computes, keeping the points of the layer drawn', () => {
    const stage = stageOf(
      'ivec2 pos = ivec2(gl_GlobalInvocationID.xy);\nimageStore(depths, ivec3(pos / 2, int(pos.x % 2)), vec4(1.0));',
      'layout(r16f) uniform restrict writeonly image2DArray depths;'
    );
    const [pass] = computePasses(stage);
    expect(pass!.target).toEqual({ kind: 'scatter', images: ['depths'], ordinal: 0, isLayered: true });
    expect(mainText(pass!.stage)).toContain('((ivec3((pos / 2), int((pos.x % 2)))).z == compute_layer)');
  });

  it('takes no store at a texel a loop writes after it as direct, as the next round stores at the written one', () => {
    const stage = stageOf(
      'ivec2 pos = ivec2(gl_GlobalInvocationID.xy);\nfor (int i = 0; i < 2; i++) {\nimageStore(first, pos, vec4(1.0));\npos += ivec2(1);\n}'
    );
    expect(() => computePasses(stage)).toThrow('expected no imageStore in a loop of a scattering stage');
  });

  it('scatters a store moved by a value the invocation computes', () => {
    const stage = stageOf(
      'ivec2 pos = ivec2(gl_GlobalInvocationID.xy);\nivec2 step = pos / 2;\nimageStore(first, pos + step, vec4(1.0));'
    );
    expect(computePasses(stage)[0]!.target.kind).toBe('scatter');
  });

  it('scatters a store at a texel other than the invocation, a pass for each store an invocation runs', () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\nimageStore(first, ivec2(id) * 2, vec4(1.0));\nimageStore(first, ivec2(id) * 2 + ivec2(1, 0), vec4(1.0));'
    );
    expect(computePasses(stage).map((pass) => pass.target)).toEqual([
      { kind: 'scatter', images: ['first'], ordinal: 0 },
      { kind: 'scatter', images: ['first'], ordinal: 1 },
    ]);
  });

  it('counts the stores of the one branch an invocation takes', () => {
    const stage = stageOf(
      'uint m = gl_GlobalInvocationID.x;\nswitch (m) {\ncase 0u: imageStore(first, ivec2(m, 0), vec4(1.0)); break;\ndefault: imageStore(second, ivec2(m, 1), vec4(2.0)); break;\n}'
    );
    expect(computePasses(stage).map((pass) => pass.target)).toEqual([
      { kind: 'scatter', images: ['first', 'second'], ordinal: 0 },
    ]);
  });

  it('counts the stores of the labels a case falls through into, up to its break', () => {
    const stage = stageOf(
      'uint m = gl_GlobalInvocationID.x;\nswitch (m) {\ncase 0u: imageStore(first, ivec2(m, 0), vec4(1.0));\ncase 1u: imageStore(first, ivec2(m, 1), vec4(1.0)); break;\ndefault: imageStore(first, ivec2(m, 2), vec4(1.0));\n}'
    );
    expect(computePasses(stage).map((pass) => pass.target)).toEqual([
      { kind: 'scatter', images: ['first'], ordinal: 0 },
      { kind: 'scatter', images: ['first'], ordinal: 1 },
    ]);
  });

  it("keeps a scatter's store in compute_value and its place in the atlas in compute_place", () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\nimageStore(second, ivec2(id) * 2, vec4(1.0));'
    );
    const text = mainText(computePasses(stage)[0]!.stage);
    expect(text).toContain('(compute_value = vec4(1.0));');
    expect(text).toContain('compute_origin_0');
    expect(text).toContain('lessThan(vec2((ivec2(id) * 2)), compute_size_0)');
  });

  it('draws a point per group for a store only one invocation of a group reaches', () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\nif (gl_LocalInvocationIndex == 9u) {\nimageStore(first, ivec2(id) / 8, vec4(1.0));\n}'
    );
    expect(computePasses(stage)[0]!.target).toEqual({
      kind: 'scatter',
      images: ['first'],
      ordinal: 0,
      local: 9,
    });
  });

  it('draws a point per invocation for a store more than one invocation of a group reaches', () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\nif (gl_LocalInvocationIndex < 2u) {\nimageStore(first, ivec2(id) / 8, vec4(1.0));\n}'
    );
    expect(computePasses(stage)[0]!.target).not.toHaveProperty('local');
  });

  it('refuses a scattering store in a loop, whose count per invocation it cannot bound', () => {
    const stage = stageOf('for (int i = 0; i < 4; i++) {\nimageStore(first, ivec2(i, 0), vec4(1.0));\n}');
    expect(() => computePasses(stage)).toThrow(
      'expected no imageStore in a loop of a scattering stage, at line 6'
    );
  });

  it('refuses a vertex stage', () => {
    const lines = [{ text: 'void main() {}', file: 't.glsl', line: 1 }];
    const vertex = parseTemplateStage('vertex', preprocess(variantLines(lines, NO_DEFINES)));
    expect(() => computePasses(vertex)).toThrow('expected a compute stage, got a vertex stage');
  });

  it("lowers Godot's octmap downsampler into one pass over its destination", () => {
    const passes = computePasses(ownTemplateStage('effects/octmap_downsampler.glsl', 'compute', ''));
    expect(passes.map((pass) => pass.target)).toEqual([{ kind: 'image', name: 'dest_octmap' }]);
  });

  it("draws Godot's SSAO blur a fragment per texel, where it stores at an ivec2 of the invocation's texel", () => {
    const passes = computePasses(
      ownTemplateStage('effects/ssao_blur.glsl', 'compute', '#define MODE_SMART\n')
    );
    expect(passes.map((pass) => pass.target)).toEqual([{ kind: 'image', name: 'dest_image' }]);
  });

  it("lowers Godot's SSAO depth downsample, whose stores and barriers sit in the functions main calls", () => {
    const targets = (defines: string) =>
      computePasses(ownTemplateStage('effects/ss_effects_downsample.glsl', 'compute', defines)).map(
        (pass) => pass.target.kind
      );
    expect(targets('')).not.toContain('scatter');
    expect(targets('#define GENERATE_MIPS\n')).toContain('tile');
  });

  it("tiles the two-dimensional caches of Godot's SSR filter, then draws its image a fragment per texel", () => {
    const passes = computePasses(
      ownTemplateStage('effects/screen_space_reflection_filter.glsl', 'compute', '')
    );
    expect(passes.at(-1)!.target).toEqual({ kind: 'image', name: 'dest' });
  });

  it("draws Godot's best-fit normal table a fragment per texel, with no atlas to place", () => {
    const passes = computePasses(ownTemplateStage('forward_clustered/best_fit_normal.glsl', 'compute', ''));
    expect(passes.map((pass) => pass.target)).toEqual([{ kind: 'image', name: 'current_image' }]);
  });

  it("fills Godot's GGX samples of octmap_roughness once, then draws its destination from them", () => {
    const passes = computePasses(ownTemplateStage('effects/octmap_roughness.glsl', 'compute', ''));
    expect(passes.map((pass) => pass.target)).toEqual([
      { kind: 'shared', array: { name: 'samples', elementType: 'vec4', length: 256 } },
      { kind: 'image', name: 'dest_octmap' },
    ]);
  });

  it('reads a shared array after its fill as a texel of its texture', () => {
    const passes = computePasses(ownTemplateStage('effects/octmap_roughness.glsl', 'compute', ''));
    const text = mainText(passes[1]!.stage);
    expect(text).toContain('texelFetch(compute_shared_samples, ivec2(int(i), 0), 0)');
    expect(text).not.toMatch(/samples\[/);
  });

  it('runs a fill over the invocations of one group and keeps the value written at its entry', () => {
    const text = mainText(
      computePasses(ownTemplateStage('effects/octmap_roughness.glsl', 'compute', ''))[0]!.stage
    );
    expect(text).toContain('uint gl_LocalInvocationIndex = lowered_invocation_1;');
    expect(text).toMatch(/if \(\(int\(sample_idx\) == compute_entry\)\)/);
    expect(text).not.toContain('imageStore');
  });

  it("scatters Godot's octmap filter into its six images, once a store of the 2 by 2 block of an array layer", () => {
    const stores = (defines: string) =>
      computePasses(ownTemplateStage('effects/octmap_filter.glsl', 'compute', defines)).map(
        (pass) => pass.target
      );
    expect(stores('')).toHaveLength(1);
    expect(stores('#define USE_TEXTURE_ARRAY\n')).toHaveLength(4);
  });

  it('tiles a shared array whose content differs by group: a pass per entry an invocation writes', () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\ncache[gl_LocalInvocationIndex] = vec4(float(id.x));\nbarrier();\nimageStore(first, ivec2(id), cache[0]);',
      'shared vec4 cache[64];'
    );
    expect(computePasses(stage).map((pass) => pass.target)).toMatchObject([
      {
        kind: 'tile',
        array: { name: 'cache', elementType: 'vec4', length: 64 },
        phase: 0,
        ordinal: 0,
        fill: 'writer',
        layers: 1,
      },
      { kind: 'image', name: 'first' },
    ]);
  });

  it('finds the group in a value it reaches through assignments written in reverse order', () => {
    const count = 4000;
    const declared = Array.from({ length: count + 1 }, (_, index) => `float a${index} = 0.0;`);
    const chain = Array.from({ length: count }, (_, index) => `a${count - index} = a${count - index - 1};`);
    const stage = stageOf(
      [
        'uvec2 id = gl_GlobalInvocationID.xy;',
        ...declared,
        ...chain,
        'a0 = float(id.x);',
        `cache[gl_LocalInvocationIndex] = vec4(a${count});`,
        'barrier();',
        'imageStore(first, ivec2(id), cache[0]);',
      ].join('\n'),
      'shared vec4 cache[64];'
    );
    expect(computePasses(stage)[0]!.target).toMatchObject({ kind: 'tile', fill: 'writer' });
  });

  it('fills a tile in one pass, a fragment per invocation keeping each of its writes in a colour of its own', () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\ncache[gl_LocalInvocationIndex] = vec4(float(id.x));\ncache[gl_LocalInvocationIndex + 64u] = vec4(1.0);\nbarrier();\nimageStore(first, ivec2(id), cache[0]);',
      'shared vec4 cache[128];'
    );
    const passes = computePasses(stage);
    expect(passes.map(({ target }) => target.kind)).toEqual(['tile', 'image']);
    const fill = mainText(passes[0]!.stage);
    expect(fill).toContain('(compute_color = lowered_cache_entry_1);');
    expect(fill).toContain('(compute_color_1 = lowered_cache_entry_2);');
    expect(fill).not.toContain('compute_writer_layer');
    expect(fill).not.toContain('discard');
  });

  it('fills a tile in one pass where each index reads a local the phase sets before its writes', () => {
    const stage = stageOf(
      'ivec2 local = ivec2(gl_LocalInvocationID.xy);\ncache[local.x * 2][local.y] = vec4(float(gl_GlobalInvocationID.x));\ncache[local.x * 2 + 1][local.y] = vec4(1.0);\nbarrier();\nimageStore(first, ivec2(gl_GlobalInvocationID.xy), cache[0][0]);',
      'shared vec4 cache[16][8];'
    );
    expect(computePasses(stage).map(({ target }) => target)).toMatchObject([
      { kind: 'tile', fill: 'writer', layers: 2 },
      { kind: 'image', name: 'first' },
    ]);
  });

  it("reads an entry's writer from its index's bits, where each part of its place is a sum over them", () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\ncache[63u - gl_LocalInvocationIndex] = vec4(float(id.x));\nbarrier();\nimageStore(first, ivec2(id), cache[gl_LocalInvocationIndex]);',
      'shared vec4 cache[64];'
    );
    const passes = computePasses(stage);
    expect(passes[0]!.target).not.toHaveProperty('writers');
    expect(printTemplateStage(passes.at(-1)!.stage)).not.toContain('compute_writers_cache');
    expect(mainText(passes.at(-1)!.stage)).toContain('(7 - (int(gl_LocalInvocationIndex) & 7))');
  });

  it("reads a writer-major entry from its write's layer of the tile's layers", () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\ncache[gl_LocalInvocationIndex] = vec4(float(id.x));\ncache[gl_LocalInvocationIndex + 64u] = vec4(1.0);\nbarrier();\nimageStore(first, ivec2(id), cache[gl_LocalInvocationIndex + 64u]);',
      'shared vec4 cache[128];'
    );
    const storing = computePasses(stage).at(-1)!.stage;
    expect(printTemplateStage(storing)).toContain('uniform sampler2DArray compute_shared_cache;');
    expect(mainText(storing)).toContain('((int((gl_LocalInvocationIndex + 64u)) >> 6) & 1))), 0)');
  });

  it("reads an entry from its writer's texel through a table of each entry's writer", () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\ncache[(gl_LocalInvocationIndex * 5u) % 64u] = vec4(float(id.x));\nbarrier();\nimageStore(first, ivec2(id), cache[gl_LocalInvocationIndex]);',
      'shared vec4 cache[64];'
    );
    const text = mainText(computePasses(stage).at(-1)!.stage);
    expect(printTemplateStage(computePasses(stage).at(-1)!.stage)).toContain(
      'uniform sampler2D compute_writers_cache;'
    );
    expect(text).toContain(
      'texelFetch(compute_writers_cache, ivec2(int(gl_LocalInvocationIndex), 0), 0).xyz'
    );
  });

  it("drops an entry fill's image stores, which the image's own pass draws", () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\nimageStore(second, ivec2(id), vec4(2.0));\nif (id.x < 4u) {\ncache[gl_LocalInvocationIndex] = vec4(1.0);\n}\nbarrier();\nimageStore(first, ivec2(id), cache[0]);',
      'shared vec4 cache[64];'
    );
    const fill = computePasses(stage).find(({ target }) => target.kind === 'tile')!;
    expect(fill.target).toMatchObject({ fill: 'entry' });
    expect(mainText(fill.stage)).not.toContain('vec4(2.0)');
  });

  it('fills a tile a fragment per entry, from its writer, when some invocations skip their write', () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\nif (id.x < 4u) {\ncache[gl_LocalInvocationIndex] = vec4(1.0);\n}\nbarrier();\nimageStore(first, ivec2(id), cache[0]);',
      'shared vec4 cache[64];'
    );
    const [fill] = computePasses(stage);
    expect(fill!.target).toMatchObject({ kind: 'tile', fill: 'entry', layers: 1 });
    const text = mainText(fill!.stage);
    expect(text).toContain('texelFetch(compute_entry_writers, ivec2(compute_tile_entry, 0), 0)');
    expect(text).toMatch(/\(compute_color = texelFetch\(compute_shared_cache, /);
    expect(text).toMatch(
      /if \(\(\(compute_ordinal == 0\) && lowered_cache_written_1\)\) \{\s*\(compute_color = lowered_cache_entry_1\);/
    );
  });

  it("drops a point fill's image stores, which the image's own pass draws, as ss_effects_downsample.glsl's mips", () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\ncache[id.x % 64u] = vec4(1.0);\nimageStore(second, ivec2(id), vec4(2.0));\nbarrier();\nimageStore(first, ivec2(id), cache[0]);',
      'shared vec4 cache[64];'
    );
    const fill = computePasses(stage).find(({ target }) => target.kind === 'tile')!;
    expect(mainText(fill.stage)).not.toContain('vec4(2.0)');
  });

  it("drops a writer fill's image stores, which the image's own pass draws", () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\ncache[gl_LocalInvocationIndex] = vec4(float(id.x));\nimageStore(second, ivec2(id), vec4(2.0));\nbarrier();\nimageStore(first, ivec2(id), cache[0]);',
      'shared vec4 cache[64];'
    );
    const fill = computePasses(stage).find(({ target }) => target.kind === 'tile')!;
    expect(fill.target).toMatchObject({ fill: 'writer' });
    expect(mainText(fill.stage)).not.toContain('vec4(2.0)');
  });

  it('keeps a point per invocation for a tile whose entries the local ids do not name', () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\ncache[id.x % 64u] = vec4(1.0);\nbarrier();\nimageStore(first, ivec2(id), cache[0]);',
      'shared vec4 cache[64];'
    );
    expect(computePasses(stage)[0]!.target).not.toHaveProperty('fill');
  });

  it("reads a tiled shared array at its entry in the invocation's group tile", () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\ncache[gl_LocalInvocationIndex] = vec4(float(id.x));\nbarrier();\nimageStore(first, ivec2(id), cache[3]);',
      'shared vec4 cache[64];'
    );
    const text = mainText(computePasses(stage)[1]!.stage);
    expect(text).toMatch(/texelFetch\(compute_shared_cache, /);
    expect(text).toContain('gl_WorkGroupID');
    expect(text).not.toMatch(/\bcache\[/);
  });

  it("keeps an invocation's own write for a read of the same entry before the barrier", () => {
    const stage = stageOf(
      'uvec2 id = gl_GlobalInvocationID.xy;\nuint i = gl_LocalInvocationIndex;\ncache[i] = vec4(float(id.x));\ncache[i] /= 2.0;\nbarrier();\nimageStore(first, ivec2(id), cache[0]);',
      'shared vec4 cache[64];'
    );
    const [fill] = computePasses(stage);
    expect(fill!.target).toMatchObject({ kind: 'tile', phase: 0, ordinal: 0 });
    expect(mainText(fill!.stage)).not.toMatch(/texelFetch\(compute_shared_cache/);
  });

  it("tiles Godot's glow blur: its two caches, each in its own barrier phase, then its image", () => {
    const passes = computePasses(
      ownTemplateStage('effects/copy.glsl', 'compute', '\n#define MODE_GAUSSIAN_BLUR\n#define MODE_GLOW\n')
    );
    expect(passes.map(({ target }) => [target.kind, 'phase' in target ? target.phase : -1])).toEqual([
      ['tile', 0],
      ['tile', 1],
      ['image', -1],
    ]);
    expect(passes.map(({ target }) => ('layers' in target ? target.layers : 0))).toEqual([4, 2, 0]);
    expect(passes.map(({ stage }) => printTemplateStage(stage)).join('\n')).not.toContain('compute_writers_');
  });

  it("unrolls the barrier loop of Godot's luminance reduction into a phase for each step", () => {
    const passes = computePasses(
      ownTemplateStage('effects/luminance_reduce.glsl', 'compute', '\n#define READ_TEXTURE\n')
    );
    expect(passes.map(({ target }) => ('phase' in target ? target.phase : target.kind))).toEqual([
      0,
      1,
      2,
      3,
      4,
      5,
      6,
      'scatter',
    ]);
    expect(passes.slice(0, 7).every(({ target }) => 'fill' in target && target.fill === 'entry')).toBe(true);
    expect(passes.at(-1)!.target).toMatchObject({ kind: 'scatter', local: 0 });
  });
});

describe('colorCountOf', () => {
  const array = { name: 'cache', elementType: 'float', length: 16 };
  const tile = (extra: object): ComputeTarget => ({ kind: 'tile', array, phase: 0, ordinal: 0, ...extra });

  it('counts a colour for each layer of a writer fill', () => {
    expect(colorCountOf(tile({ fill: 'writer', layers: 3 }))).toBe(3);
  });

  it('counts one colour for an entry fill', () => {
    expect(colorCountOf(tile({ fill: 'entry', layers: 3 }))).toBe(1);
  });

  it('counts one colour for a tile drawn as points', () => {
    expect(colorCountOf(tile({}))).toBe(1);
  });

  it('counts a colour for each layer of an image drawn together', () => {
    expect(colorCountOf({ kind: 'image', name: 'first', layers: [0, 1, 2, 3] })).toBe(4);
  });

  it('counts one colour for an image of one layer', () => {
    expect(colorCountOf({ kind: 'image', name: 'first', layer: 2 })).toBe(1);
    expect(colorCountOf({ kind: 'image', name: 'first' })).toBe(1);
  });

  it('counts one colour for a shared array and for scatter points', () => {
    expect(colorCountOf({ kind: 'shared', array })).toBe(1);
    expect(colorCountOf({ kind: 'scatter', images: ['first'], ordinal: 0 })).toBe(1);
  });
});
