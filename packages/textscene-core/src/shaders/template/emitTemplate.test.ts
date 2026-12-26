import * as THREE from 'three';
import { screenCoordinate, texture, uv, vec2 } from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { fragmentSamples, generatedFragmentShader } from '../generatedShader.testkit';
import { textureKeyOf } from '../uniforms/programKey.js';
import { parse } from '../language/parse.js';
import { tokenize } from '../language/tokenizer.js';
import { emitTemplateStage, programResources } from './emitTemplate.js';
import { compileMaterial, linkTemplateStage } from './link.js';
import { MODE_TABLES } from './modeTables.generated.js';
import { parseTemplateStage } from './parseTemplate.js';
import { preprocess } from './preprocess.js';
import { variantLines } from './variant.js';
import { DEFAULT_SKY } from '../sky/defaultSky.testkit';
import { stageLinesOf } from './stages.js';

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

/** The emitted template stage whose `main` is `body` and leaves its result in `color`. */
function stageOf(globals: string, body: string, resources = programResources()) {
  const text = `layout(location = 0) out vec4 color;\n${globals}\nvoid main() {\n${body}\n}`;
  const lines = stageLinesOf(text, 't.glsl');
  const stage = parseTemplateStage('fragment', preprocess(variantLines(lines, NO_DEFINES)));
  return emitTemplateStage(stage, new Map(), { name: 'color', type: 'vec4' }, resources);
}

const SPECIALISED = 'layout(constant_id = 0) const uint packed = 3u;';
const SPECIALISED_BODY = 'color = vec4(float(packed));';

/** The fragment GLSL of `stageOf(globals, body)`. */
const fragmentOf = (globals: string, body: string) => generatedFragmentShader(stageOf(globals, body).result);

function skyFragment() {
  const material = compileMaterial(parse(tokenize(DEFAULT_SKY, 'user.gdshader')), MODE_TABLES.sky!);
  const stage = linkTemplateStage('environment/sky.glsl', 'fragment', '', material);
  const inputs = new Map<string, Node>([
    ['uv_interp', vec2(uv()) as unknown as Node],
    ['gl_FragCoord', screenCoordinate as unknown as Node],
  ]);
  return emitTemplateStage(stage, inputs, { name: 'frag_color', type: 'vec4' });
}

describe('emitTemplateStage', () => {
  it("builds the sky's fragment stage as one program", () => {
    expect(generatedFragmentShader(skyFragment().result)).toContain('pow(');
  });

  it('gives each member of a uniform block a uniform by its name', () => {
    expect(skyFragment().uniforms.has('params.time')).toBe(true);
  });

  it('gives each member of an array of structs an array', () => {
    expect(skyFragment().uniforms.has('directional_lights.data.direction_energy')).toBe(true);
  });

  it('gives each texture a node to bind', () => {
    expect([...skyFragment().textures.keys()]).toContain('volumetric_fog_texture');
  });

  it('gives a uniform of the default block a uniform by its name', () => {
    expect(stageOf('uniform float strength;', 'color = vec4(strength);').uniforms.has('strength')).toBe(true);
  });

  it('names the members of a block with no instance name by the block name', () => {
    const { uniforms } = stageOf(
      'layout(std140) uniform Tonemap { float exposure; };',
      'color = vec4(exposure);'
    );
    expect(uniforms.has('Tonemap.exposure')).toBe(true);
  });

  it("compares a GLES shadow sampler's reads with the depth, as a combined shadow sampler does", () => {
    const resources = programResources();
    resources.textures.set('atlas', texture(new THREE.DepthTexture(1, 1)) as unknown as TextureNode);
    const { result } = stageOf(
      'uniform highp sampler2DShadow atlas;',
      'color = vec4(textureProjLod(atlas, vec4(0.5, 0.5, 0.25, 1.0), 0.0));',
      resources
    );
    expect(generatedFragmentShader(result)).toMatch(/uniform (highp )?sampler2DShadow/);
  });

  it('gives a const global its folded value', () => {
    expect(fragmentOf('const float HALF = 1.0 / 2.0;', 'color = vec4(HALF);')).toMatch(/vec4\(\s*0\.5\s*\)/);
  });

  it("draws a uint switch's int labels as uint comparisons, as glslang converts them", () => {
    const block = 'layout(set = 0, binding = 0, std140) uniform Params {\n\tuint mode;\n} params;';
    const body =
      'float v = 0.0;\nswitch (params.mode) {\ncase 0: { v = 1.0; } break;\ncase 1: v = 2.0;\n}\ncolor = vec4(v);';
    expect(fragmentOf(block, body)).toMatch(/==\s*uint\(\s*1\s*\)|==\s*1u/);
  });

  it("reads a block's members from a buffer of its own slots, which three leaves out of its blocks", () => {
    const block = 'layout(set = 0, binding = 0, std140) uniform Params {\n\tuvec4 lights;\n} params;';
    const fragment = fragmentOf(block, 'color = vec4(params.lights);');
    expect([/uvec4 nodeUniform\d+\[1\]/.test(fragment), /uint nodeUniform/.test(fragment)]).toEqual([
      true,
      false,
    ]);
  });

  it('reads a texture a function takes as an argument from the texture the call passes', () => {
    const globals = [
      'layout(set = 0, binding = 1) uniform texture2D shadow_atlas;',
      'layout(set = 0, binding = 2) uniform sampler shadow_sampler;',
      'vec4 sampled(texture2D atlas) { return texture(sampler2D(atlas, shadow_sampler), vec2(0.5)); }',
    ].join('\n');
    expect(fragmentOf(globals, 'color = sampled(shadow_atlas);')).toMatch(/texture\(\s*nodeUniform/);
  });

  describe('a uniform struct that a function takes as an argument', () => {
    const KERNEL = [
      'struct Scene {\n\tvec4 kernel[4];\n\tvec4 tint;\n};',
      'layout(set = 0, binding = 3, std140) uniform SceneBlock {\n\tScene data;\n} scene_block;',
    ].join('\n');

    it('is read in place, not copied into a parameter at each call', () => {
      const globals = `${KERNEL}\nvec4 shade(Scene scene) { return scene.kernel[2] * scene.tint; }`;
      expect(fragmentOf(globals, 'color = shade(scene_block.data);')).toMatch(/vec4 sl\d+_shade \(\s*\)/);
    });

    it('is copied into a parameter when the function writes it', () => {
      const globals = `${KERNEL}\nvec4 shade(Scene scene) { scene.tint *= 2.0; return scene.tint; }`;
      expect(fragmentOf(globals, 'color = shade(scene_block.data);')).toMatch(
        /vec4 sl\d+_shade \( vec4\[4\] p0/
      );
    });
  });

  describe('a guard on a specialisation constant', () => {
    const guarded = (packed: string, guard = 'is_on()') =>
      fragmentOf(
        [
          `layout(constant_id = 0) const uint packed = ${packed};`,
          'bool is_on() { return (packed & 1u) != 0u; }',
          'layout(set = 0, binding = 1) uniform texture2D atlas;',
          'layout(set = 0, binding = 2) uniform sampler atlas_sampler;',
          'layout(set = 0, binding = 3, std140) uniform Params {\n\tuint mode;\n} params;',
        ].join('\n'),
        `color = vec4(0.0);\nif (${guard}) { color = texture(sampler2D(atlas, atlas_sampler), vec2(0.5)); }`
      );

    it('emits no read of a branch the guard folds off, as a driver drops it', () => {
      expect(guarded('0u')).not.toMatch(/uniform sampler2D/);
    });

    it('emits the branch the guard folds on', () => {
      expect(guarded('1u')).toMatch(/uniform sampler2D/);
    });

    it('folds an `&&` whose first operand folds off, whatever the second reads', () => {
      expect(guarded('0u', 'is_on() && params.mode != 0u')).not.toMatch(/uniform sampler2D/);
    });

    it('keeps a guard that reads a uniform (edge case)', () => {
      expect(guarded('1u', 'is_on() && params.mode != 0u')).toMatch(/uniform sampler2D/);
    });
  });

  describe('a guard on a specialised block member', () => {
    const FLAGS = 'params.flags';
    const GLOBALS = [
      'layout(set = 0, binding = 1) uniform texture2D atlas;',
      'layout(set = 0, binding = 2) uniform sampler atlas_sampler;',
      'layout(set = 0, binding = 3, std140) uniform Params {\n\tuint flags;\n} params;',
    ].join('\n');
    const guarded = (flags: number) => {
      const resources = programResources({ specialisedMembers: new Set([FLAGS]) });
      const globals = GLOBALS;
      const body =
        'color = vec4(0.0);\nif (bool(params.flags & 4u)) { color = texture(sampler2D(atlas, atlas_sampler), vec2(0.5)); }';
      stageOf(globals, body, resources);
      resources.uniforms.specialisations.get(FLAGS)!.value = flags;
      return generatedFragmentShader(stageOf(globals, body, resources).result);
    };

    it('emits no read of a branch whose member folds off', () => {
      expect(guarded(0)).not.toMatch(/uniform sampler2D/);
    });

    it('emits the branch at the value a binding writes', () => {
      expect(guarded(4)).toMatch(/uniform sampler2D/);
    });

    it('emits only the operand a folded `?:` takes', () => {
      const resources = programResources({ specialisedMembers: new Set([FLAGS]) });
      const body =
        'color = bool(params.flags & 4u) ? texture(sampler2D(atlas, atlas_sampler), vec2(0.5)) : vec4(0.0);';
      expect(generatedFragmentShader(stageOf(GLOBALS, body, resources).result)).not.toMatch(
        /uniform sampler2D/
      );
    });

    it('keeps an `if` on a texture read, whose sampler is no literal', () => {
      const body =
        'color = vec4(0.0);\nif (texture(sampler2D(atlas, atlas_sampler), vec2(0.5)).a < 0.5) { color = vec4(1.0); }';
      expect(generatedFragmentShader(stageOf(GLOBALS, body).result)).toMatch(/uniform sampler2D/);
    });
  });

  it('folds a specialisation constant to its declared value', () => {
    expect(fragmentOf(SPECIALISED, SPECIALISED_BODY)).toMatch(/vec4\(\s*3\.0\s*\)/);
  });

  it('folds a specialisation constant to the value a binding writes, at the next emission', () => {
    const resources = programResources();
    stageOf(SPECIALISED, SPECIALISED_BODY, resources);
    resources.uniforms.specialisations.get('packed')!.value = 64;
    expect(generatedFragmentShader(stageOf(SPECIALISED, SPECIALISED_BODY, resources).result)).toMatch(
      /vec4\(\s*64\.0\s*\)/
    );
  });

  it('writes a call of a built-in that stands as a statement', () => {
    expect(fragmentOf('', 'color = vec4(1.0);\nmax(1.0, 2.0);')).toContain('vec4( 1.0, 1.0, 1.0, 1.0 )');
  });

  it.each(['textureCubeArray', 'utexture3D'])('refuses a %s it has no node for, by its name', (type) => {
    expect(() => fragmentOf(`uniform ${type} layers;`, 'color = vec4(1.0);')).toThrow(`${type} layers`);
  });

  it('fetches a utexture2D as unsigned texels', () => {
    const globals = 'uniform utexture2D lanes;\nlayout(set = 0, binding = 2) uniform sampler lane_sampler;';
    const fetch = 'texelFetch(usampler2D(lanes, lane_sampler), ivec2(0), 0)';
    expect(fragmentOf(globals, `color = vec4(${fetch});`)).toMatch(/uvec4|usampler2D/);
  });

  it.each([
    ['utexture2D', 'usampler2D(lanes, state)', 'floatBitsToUint'],
    ['itexture2D', 'isampler2D(lanes, state)', 'floatBitsToInt'],
    ['texture2D', 'sampler2D(lanes, state)', null],
    ['usampler2D', 'lanes', 'floatBitsToUint'],
    ['isampler2D', 'lanes', 'floatBitsToInt'],
    ['sampler2D', 'lanes', null],
  ] as const)('keys the %s template fetch on its integer conversion', (type, sampler, conversion) => {
    const generate = (depth: THREE.DepthTexture) => {
      const state = sampler === 'lanes' ? '' : '\nlayout(set = 0, binding = 2) uniform sampler state;';
      const globals = `uniform ${type} lanes;${state}`;
      const fetch = `texelFetch(${sampler}, ivec2(0), 0)`;
      const stage = stageOf(globals, `color = vec4(${fetch});`);
      const node = stage.textures.get('lanes')!;
      node.value = depth;
      const key = textureKeyOf(node);
      const code = generatedFragmentShader(stage.result);
      depth.dispose();
      return { key, code };
    };
    const integer = generate(new THREE.DepthTexture(1, 1, THREE.UnsignedIntType));
    const floating = generate(new THREE.DepthTexture(1, 1, THREE.FloatType));
    expect(integer.code).not.toMatch(/\bfloatBitsTo(?:Int|Uint)\s*\(/);
    if (conversion) expect(floating.code).toContain(conversion);
    else expect(floating.code).not.toMatch(/\bfloatBitsTo(?:Int|Uint)\s*\(/);
    expect(integer.key !== floating.key).toBe(conversion !== null);
  });

  it('holds a global that a function writes in main, and passes it to the function', () => {
    const text = fragmentOf('float level;\nvoid raise() { level = 0.25; }', 'raise();\ncolor = vec4(level);');
    expect(text).toMatch(/inout float|0\.25/);
    expect(text).toMatch(/fragColor = /);
  });

  it('writes the result from a function main calls', () => {
    const globals = 'void shade() { color = vec4(0.75); }';
    expect(fragmentOf(globals, 'shade();')).toContain('0.75');
  });

  it('names a function of leading or doubled underscores with no two underscores in a row', () => {
    const text = fragmentOf('vec4 _half__of(vec4 x) { return x * 0.5; }', 'color = _half__of(vec4(1.0));');
    expect(text).toContain('half_of');
    expect(text).not.toMatch(/\w__\w/);
  });

  it.each([
    ['texture2DArray', 'sampler2DArray', 'vec3(0.5)'],
    ['texture3D', 'sampler3D', 'vec3(0.5)'],
    ['textureCube', 'samplerCube', 'vec3(0.0, 0.0, 1.0)'],
  ])('gives each unbound %s a sampler of its own', (type, sampler, at) => {
    const globals = `uniform ${type} near;\nuniform ${type} far;\nuniform sampler s;`;
    const body = `color = texture(${sampler}(near, s), ${at}) + texture(${sampler}(far, s), ${at});`;
    expect(fragmentOf(globals, body).match(new RegExp(`uniform (\\w+ )?${sampler} `, 'g'))).toHaveLength(2);
  });

  it('combines a texture with its sampler at the read when the coordinates change a variable', () => {
    const globals = 'uniform texture2D map;\nuniform texture2D grid;\nuniform sampler s;';
    const stage = stageOf(
      globals,
      [
        'vec2 size = vec2(textureSize(sampler2D(grid, s), 0));',
        'int i = 0;',
        'color = texture(sampler2D(map, s), vec2(float(i++)) / size);',
      ].join('\n')
    );
    const samples = fragmentSamples(stage.result);
    expect(samples).toContain(stage.textures.get('map'));
    expect(samples).not.toContain(stage.textures.get('grid'));
  });

  it('gives each texture of an array of textures its own node, by its index', () => {
    const globals = 'uniform texture2D maps[2];\nuniform sampler s;';
    const text = fragmentOf(globals, 'color = texture(sampler2D(maps[1], s), vec2(0.5));');
    expect(text.match(/uniform sampler2D/g)).toHaveLength(1);
  });
});

describe('emitTemplateStage on a subgroup of one lane', () => {
  it.each([
    ['subgroupBroadcastFirst(0.25)', 'vec4( 0.25'],
    ['subgroupMax(0.25)', 'vec4( 0.25'],
    ['subgroupMin(0.25)', 'vec4( 0.25'],
    ['subgroupAdd(0.25)', 'vec4( 0.25'],
    ['float(subgroupOr(3u))', '3u'],
    ['subgroupShuffle(0.25, 0u)', 'vec4( 0.25'],
    ['subgroupInclusiveMul(0.25)', 'vec4( 0.25'],
    ['subgroupClusteredXor(3u, 1u).x', '3u'],
  ])('reads %s as its operand', (call, operand) => {
    const text = fragmentOf('', `color = vec4(${call});`);
    expect(text).toContain(operand);
    expect(text).not.toContain('subgroup');
  });

  it('reads a ballot as the lane bit of its own invocation only', () => {
    const body = 'uvec4 ballot = subgroupBallot(true);\ncolor = vec4(float(subgroupBallotBitCount(ballot)));';
    const text = fragmentOf('', body);
    expect(text).toMatch(/uvec4\( \w+, 0u, 0u, 0u \)/);
    expect(text).toMatch(/\.x & 1u/);
    expect(text).not.toContain('subgroup');
  });

  it.each([
    ['subgroupExclusiveAdd(0.25)', /vec4\( 0\.0/],
    ['subgroupExclusiveMul(0.25)', /vec4\( 1\.0/],
    ['float(subgroupExclusiveMin(3u))', /4294967295u/],
    ['float(subgroupExclusiveMax(3))', /float\( \( -2147483647 - 1 \) \)/],
  ])('reads %s as the identity of its operation', (call, identity) => {
    const text = fragmentOf('', `color = vec4(${call});`);
    expect(text).toMatch(identity);
    expect(text).not.toContain('subgroup');
  });

  it('reads gl_SubgroupSize as one', () => {
    expect(fragmentOf('', 'color = vec4(float(gl_SubgroupSize));')).toMatch(/vec4\( 1\.0|1u/);
  });

  it('extracts a bit of a ballot by its word and its bit', () => {
    const body = 'color = vec4(subgroupBallotBitExtract(uvec4(2u), 33u) ? 1.0 : 0.0);';
    const text = fragmentOf('', body);
    expect(text).toMatch(/>> /);
    expect(text).not.toContain('subgroup');
  });

  it('elects the one invocation, and votes with its own value', () => {
    const body = 'color = vec4(subgroupElect() && subgroupAll(true) && subgroupAny(true) ? 1.0 : 0.0);';
    expect(fragmentOf('', body)).not.toContain('subgroup');
  });
});
