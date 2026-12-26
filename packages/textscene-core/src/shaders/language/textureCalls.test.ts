import { describe, expect, it } from 'vitest';
import {
  Data3DTexture,
  DataArrayTexture,
  DataTexture,
  DepthTexture,
  FloatType,
  IntType,
  LessEqualCompare,
  LinearMipmapLinearFilter,
  RedFormat,
  RGBAIntegerFormat,
  UnsignedIntType,
} from 'three';
import { float, int, ivec2, ivec3, texture, texture3D, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { readFlipFrom, readRowsReversed } from './readAsStored';
import { NodeMaterial, type Node, type NodeFrame, type TextureNode } from 'three/webgpu';
import {
  generatedFragmentShader,
  generatedProgram,
  generatedVertexShader,
} from '../generatedShader.testkit.js';
import { builtInCall } from './emitBuiltIn.js';
import { instruction } from './instructions.js';
import { GLSL_FUNCTION_ROWS } from '../template/glslBuiltIns.js';
import { IntegerReadNode, SamplerChoice } from './textureCalls.js';
import { levelCountOf } from './textureQueries.js';
import { treeOf } from './parsedTree.testkit.js';
import { GODOT_SAMPLING } from '../uniforms/samplerState.js';
import { SAMPLER_DEFAULTS } from '../uniforms/samplerTextures.js';
import { SamplerBinding } from '../uniforms/samplerUniform.js';
import { recordGodotFormat } from '../../resources/textures/sourceColorSpace.js';

const flat = () => texture(new DataTexture(new Uint8Array(4), 1, 1)) as unknown as Node;
const layers = () => texture(new DataArrayTexture(new Uint8Array(4), 1, 1, 1)) as unknown as Node;
const volume = () => texture3D(new Data3DTexture(new Uint8Array(4), 1, 1, 1)) as unknown as Node;
const uv = () => vec2(0.25, 0.75) as unknown as Node;

function depth(): Node {
  const atlas = new DepthTexture(1, 1);
  atlas.compareFunction = LessEqualCompare;
  return texture(atlas) as unknown as Node;
}
const lod = () => float(1.5) as unknown as Node;

/** The GLSL of the call of row `id`, the shading language's or GLSL's own, over `operands`, as a colour. */
function glslOf(id: string, operands: Node[]): string {
  const name = id.slice(0, id.indexOf('('));
  const row = instruction(id) ?? GLSL_FUNCTION_ROWS.get(name)!.find((glslRow) => glslRow.id === id)!;
  const node = builtInCall(name, row, operands) as unknown as { x: Node };
  return generatedFragmentShader(vec4(node as never) as unknown as Node);
}

describe('builtInCall of a texture function', () => {
  it('samples a one-channel Lum8 volume as opaque gray and preserves a stored red volume', () => {
    const sheet = new Data3DTexture(new Uint8Array([73]), 1, 1, 1);
    sheet.format = RedFormat;
    const glsl = () =>
      glslOf('texture(sampler3D,vec3)', [texture3D(sheet) as unknown as Node, vec3(0.5) as unknown as Node]);
    const opaque = /vec4\( (node(?:Var|Const)\d+), \1, \1, 1\.0 \)/;
    expect(glsl()).not.toMatch(opaque);
    recordGodotFormat(sheet, 'Lum8');
    expect(glsl()).toMatch(opaque);
  });

  it('samples with texture', () => {
    expect(glslOf('texture(sampler2D,vec2)', [flat(), uv()])).toMatch(/texture\( nodeUniform\d+, /);
  });

  it('adds the bias of texture', () => {
    expect(glslOf('texture(sampler2D,vec2,float)', [flat(), uv(), lod()])).toMatch(/texture\(.*, 1\.5 \)/);
  });

  it('reads a layer of a 2D array from the third lane', () => {
    const glsl = glslOf('texture(sampler2DArray,vec3)', [layers(), vec3(0.25, 0.75, 2) as unknown as Node]);
    expect(glsl).toMatch(/texture\( nodeUniform\d+, vec3\(/);
  });

  it('rounds a sampled layer half to even', () => {
    const glsl = glslOf('texture(sampler2DArray,vec3)', [layers(), vec3(0.25, 0.75, 1.5) as unknown as Node]);
    expect(glsl).toContain('floor(');
  });

  it('reads a cube array from the layers of a 2D array, as WebGL 2 has no cube array texture', () => {
    const cubes = texture(new DataArrayTexture(new Uint8Array(4 * 12), 1, 1, 12)) as unknown as Node;
    const glsl = glslOf('texture(samplerCubeArray,vec4)', [cubes, vec4(1, 0.2, -0.3, 1) as unknown as Node]);
    expect(glsl).toMatch(/uniform .*sampler2DArray/);
    expect(glsl).toContain('texelFetch(');
    expect(glsl).not.toMatch(/uniform \w*samplerCube/);
  });

  // GLSL ES 3.00 has derivatives in the fragment stage only, and an implicit level outside it is level 0.
  it('reads level 0 of a cube array in the vertex stage, with no derivative', () => {
    const cubes = texture(new DataArrayTexture(new Uint8Array(4 * 6), 1, 1, 6)) as unknown as Node;
    const operands = [cubes, vec4(1, 0.2, -0.3, 0) as unknown as Node];
    const read = builtInCall('texture', instruction('texture(samplerCubeArray,vec4)')!, operands);
    const glsl = generatedVertexShader((read as unknown as { xyz: Node }).xyz);
    expect(glsl).toContain('texelFetch(');
    expect(glsl).not.toMatch(/dFd[xy]/);
  });

  it('reads the implicit level of one cube array read in each stage that reaches it', () => {
    const cubes = texture(new DataArrayTexture(new Uint8Array(4 * 6), 1, 1, 6)) as unknown as Node;
    const operands = [cubes, vec4(1, 0.2, -0.3, 0) as unknown as Node];
    const read = builtInCall('texture', instruction('texture(samplerCubeArray,vec4)')!, operands);
    const { vertex, fragment } = generatedProgram({
      positionNode: (read as unknown as { xyz: Node }).xyz,
      fragmentNode: read,
    });
    expect(vertex).not.toMatch(/dFd[xy]/);
    expect(fragment).toMatch(/dFd[xy]/);
  });

  it('holds the derivatives of the direction in one variable for every cube array of a sampler array', () => {
    const cubes = () =>
      texture(new DataArrayTexture(new Uint8Array(4 * 6), 1, 1, 6)) as unknown as TextureNode;
    const choice = new SamplerChoice(
      [cubes(), cubes()],
      int(1).toVar() as unknown as Node
    ) as unknown as Node;
    const glsl = glslOf('texture(samplerCubeArray,vec4)', [choice, vec4(1, 0.2, -0.3, 0) as unknown as Node]);
    const variables = new Set([...glsl.matchAll(/(\w+) = dFdx\(/g)].map(([, name]) => name));
    expect(variables.size).toBe(1);
  });

  it('samples a 3D texture with texture', () => {
    expect(glslOf('texture(sampler3D,vec3)', [volume(), vec3(0.5) as unknown as Node])).toMatch(
      /texture\( nodeUniform\d+, /
    );
  });

  it('reads a level with textureLod', () => {
    expect(glslOf('textureLod(sampler2D,vec2,float)', [flat(), uv(), lod()])).toContain('textureLod(');
  });

  it('reads a level at a texel offset with textureLodOffset', () => {
    const offset = ivec2(0, -1) as unknown as Node;
    expect(glslOf('textureLodOffset(sampler2D,vec2,float,ivec2)', [flat(), uv(), lod(), offset])).toMatch(
      /textureLodOffset\( nodeUniform\d+, .*, 1\.5, ivec2\( 0, -1 \) \)/
    );
  });

  it("moves a reversed read's offset down Godot's rows, as ss_effects_downsample.glsl reads the frame", () => {
    const frame = flat() as unknown as TextureNode;
    readRowsReversed(frame);
    const offset = ivec2(0, 2) as unknown as Node;
    expect(glslOf('textureLodOffset(sampler2D,vec2,float,ivec2)', [frame, uv(), lod(), offset])).toContain(
      'ivec2( ( ivec2( 0, 2 ) ).x, -( ivec2( 0, 2 ) ).y )'
    );
  });

  it("reads an offset both ways where a uniform decides the flip, as a canvas texture's rows", () => {
    const frame = flat() as unknown as TextureNode;
    readFlipFrom(frame, uniform(true));
    const offset = ivec2(0, 2) as unknown as Node;
    const glsl = glslOf('textureLodOffset(sampler2D,vec2,float,ivec2)', [frame, uv(), lod(), offset]);
    expect(glsl).toContain('ivec2( ( ivec2( 0, 2 ) ).x, -( ivec2( 0, 2 ) ).y )');
    expect(glsl).toMatch(/textureLodOffset\( nodeUniform\d+, .*, ivec2\( 0, 2 \) \)/);
  });

  it('reads with gradients with textureGrad', () => {
    const gradient = () => vec2(0.1, 0) as unknown as Node;
    expect(glslOf('textureGrad(sampler2D,vec2,vec2,vec2)', [flat(), uv(), gradient(), gradient()])).toContain(
      'textureGrad('
    );
  });

  it('passes the gradients of a 3D texture as vec3', () => {
    const gradient = () => vec3(0.01, 0, 0) as unknown as Node;
    const glsl = glslOf('textureGrad(sampler3D,vec3,vec3,vec3)', [
      volume(),
      vec3(0.5) as unknown as Node,
      gradient(),
      gradient(),
    ]);
    expect(glsl).toMatch(
      /textureGrad\( nodeUniform\d+, .*vec3\( 0\.01, 0\.0, 0\.0 \), vec3\( 0\.01, 0\.0, 0\.0 \) \)/
    );
  });

  it('reads a texel with texelFetch', () => {
    const texel = ivec2(1, 0) as unknown as Node;
    expect(glslOf('texelFetch(sampler2D,ivec2,int)', [flat(), texel, int(0) as unknown as Node])).toContain(
      'texelFetch('
    );
  });

  it('reads a texel of a layer with texelFetch', () => {
    const texel = ivec3(1, 0, 2) as unknown as Node;
    expect(
      glslOf('texelFetch(sampler2DArray,ivec3,int)', [layers(), texel, int(0) as unknown as Node])
    ).toMatch(/texelFetch\( nodeUniform\d+, ivec3\(/);
  });

  it('measures a level with textureSize', () => {
    expect(glslOf('textureSize(sampler2D,int)', [flat(), int(0) as unknown as Node])).toContain(
      'textureSize('
    );
  });

  it('measures the window of a windowed texture, not the texture it binds', () => {
    const windowed = Object.assign(flat(), {
      windowSize: () => ivec2(7, 5),
      windowLevelCount: () => int(9),
      lastReadLevel: () => float(8),
    });

    expect(glslOf('textureSize(sampler2D,int)', [windowed, int(0) as unknown as Node])).toContain(
      'ivec2( 7, 5 )'
    );
  });

  it.each([
    ['normalised', new DataTexture(), false],
    ['signed', new DataTexture(null, 1, 1, RGBAIntegerFormat, IntType), true],
    ['unsigned', new DataTexture(null, 1, 1, RGBAIntegerFormat, UnsignedIntType), true],
    ['float depth', new DepthTexture(1, 1, FloatType), false],
    ['unsigned depth', new DepthTexture(1, 1, UnsignedIntType), true],
  ] as const)(
    'keys an integer read of a %s texture by whether it needs a bit conversion',
    (_, value, integer) => {
      const sampler = texture(value) as unknown as Node;
      const glsl = glslOf('texture(usampler2D,vec2)', [sampler, uv()]);
      expect(IntegerReadNode.keyOf(value)).toBe(integer);
      expect(/\bfloatBitsToUint\s*\(/.test(glsl)).toBe(!integer);
    }
  );

  // Godot's Vulkan driver reads an RGBA8 texel through a usampler2D as the bits of its floats.
  it('reads the float bits of a normalised texture through an integer sampler', () => {
    expect(glslOf('texture(usampler2D,vec2)', [flat(), uv()])).toContain('floatBitsToUint(');
  });

  it('reads an integer texture through an integer sampler as it is', () => {
    const integer = new DataTexture(new Uint32Array(4), 1, 1, RGBAIntegerFormat, UnsignedIntType);
    const glsl = glslOf('texture(usampler2D,vec2)', [texture(integer) as unknown as Node, uv()]);
    expect(glsl).not.toContain('floatBitsToUint(');
  });

  it('reads an integer texture bound after the call is built as it is', () => {
    const sampler = texture(new DataTexture(new Uint8Array(4), 1, 1)) as unknown as TextureNode;
    const node = builtInCall('texture', instruction('texture(usampler2D,vec2)')!, [
      sampler as unknown as Node,
      uv(),
    ]);
    sampler.value = new DataTexture(new Uint32Array(4), 1, 1, RGBAIntegerFormat, UnsignedIntType);
    expect(generatedFragmentShader(vec4(node as never) as unknown as Node)).not.toContain('floatBitsToUint(');
  });

  it.each([
    ['an integer', new DataTexture(new Uint32Array(4), 1, 1, RGBAIntegerFormat, UnsignedIntType), 1],
    ['another normalised', new DataTexture(new Uint8Array(4), 1, 1), 0],
  ])(
    'disposes the material for %s texture bound after the build only if its kind changes',
    (_, bound, disposals) => {
      const sampler = texture(new DataTexture(new Uint8Array(4), 1, 1)) as unknown as TextureNode;
      const call = builtInCall('texture', instruction('texture(usampler2D,vec2)')!, [
        sampler as unknown as Node,
        uv(),
      ]);
      generatedFragmentShader(vec4(call as never) as unknown as Node);
      sampler.value = bound;
      const material = new NodeMaterial();
      let disposed = 0;
      material.addEventListener('dispose', () => disposed++);
      // `builtInCall` converts the read to the row's type.
      const read = (call as unknown as { node: Node }).node;
      read.update({ material } as unknown as NodeFrame);
      expect(disposed).toBe(disposals);
    }
  );

  it('samples each element of a sampler array at a computed index and picks one', () => {
    const elements = [flat(), flat()] as unknown as TextureNode[];
    const choice = new SamplerChoice(elements, int(1).toVar() as unknown as Node) as unknown as Node;
    const glsl = glslOf('texture(sampler2D,vec2)', [choice, uv()]);
    expect(glsl.match(/texture\( nodeUniform/g)).toHaveLength(2);
  });

  it('reads each run of elements bound to one node once, picked by the index range', () => {
    const [low, high] = [flat(), flat()] as unknown as TextureNode[];
    const elements = [low!, low!, low!, high!, high!];
    const choice = new SamplerChoice(elements, int(1).toVar() as unknown as Node) as unknown as Node;
    const glsl = glslOf('texture(sampler2D,vec2)', [choice, uv()]);
    expect(glsl.match(/texture\( nodeUniform/g)).toHaveLength(2);
    expect(glsl).toMatch(/< 3/);
  });

  it('compares the third lane with the depth for a shadow sampler', () => {
    const glsl = glslOf('texture(sampler2DShadow,vec3)', [depth(), vec3(0.25, 0.75, 0.5) as unknown as Node]);
    expect(glsl).toMatch(/sampler2DShadow nodeUniform\d+;/);
    expect(glsl).toMatch(/texture\( nodeUniform\d+, vec3\( .*0\.25, 0\.75.*, .*0\.5.* \) \)/);
  });

  it('divides the depth too for textureProj of a shadow sampler', () => {
    const glsl = glslOf('textureProj(sampler2DShadow,vec4)', [
      depth(),
      vec4(0.5, 0.25, 1, 2) as unknown as Node,
    ]);
    expect(glsl).toMatch(/sampler2DShadow nodeUniform\d+;/);
    expect(glsl).toMatch(/texture\( nodeUniform\d+, vec3\( \w+, \( vec4\(.*\)\.z \/ vec4\(.*\)\.w \) \) \)/);
  });

  it('divides the coordinate by its last lane for textureProj', () => {
    const glsl = glslOf('textureProj(sampler2D,vec3)', [flat(), vec3(0.5, 0.25, 2) as unknown as Node]);
    expect([glsl.includes('texture('), / \/ /.test(glsl)]).toEqual([true, true]);
  });

  it('gathers one channel of the four texels around the coordinate', () => {
    const glsl = glslOf('textureGather(sampler2D,vec2,int)', [flat(), uv(), int(2) as unknown as Node]);
    expect([glsl.match(/textureLod\( nodeUniform/g)?.length, glsl.match(/\[ 2 \]/g)?.length]).toEqual([4, 4]);
  });

  it('gathers a depth texture, whose read three types as one float, as a vec4 per texel', () => {
    const depth = texture(new DepthTexture(1, 1)) as unknown as Node;
    const glsl = glslOf('textureGather(sampler2D,vec2)', [depth, uv()]);
    const sampler = glsl.match(/\buniform\s+(?:\w+\s+)?sampler2D\s+(\w+)\s*;/)?.[1];
    expect(sampler).toBeDefined();
    const taps = [...glsl.matchAll(/\btextureLod\s*\(\s*(\w+)\s*,/g)].map((match) => match[1]);
    expect(taps).toEqual(Array(4).fill(sampler));
    expect(glsl.match(/\bvec4\s*\([^()]+\)\s*\[\s*0\s*\]/g)).toHaveLength(4);
  });

  it('gathers inline, so a compiler drops each texel no swizzle reads', () => {
    const glsl = glslOf('textureGather(sampler2D,vec2,int)', [flat(), uv(), int(2) as unknown as Node]);
    expect(glsl).not.toContain('tsl_textureGather');
  });

  it('gathers a cube texture from the four texel centres of the face the direction picks', () => {
    const declaration = treeOf('uniform samplerCube s;').uniforms[0]!;
    const context = {
      defaults: SAMPLER_DEFAULTS.spatial!,
      sampling: GODOT_SAMPLING,
      usesLinearColors: false,
    };
    const cube = new SamplerBinding(declaration, context).value as unknown as Node;
    const glsl = glslOf('textureGather(samplerCube,vec3)', [cube, vec3(1, 0.2, -0.3) as unknown as Node]);
    expect(glsl.match(/textureLod\( nodeUniform/g)).toHaveLength(4);
  });
});

describe('builtInCall of a texture query', () => {
  const mipmapped = () => {
    const levels = new DataTexture(new Uint8Array(64), 4, 4);
    levels.mipmaps = [4, 2, 1].map((size) => ({
      data: new Uint8Array(size * size * 4),
      width: size,
      height: size,
    })) as never;
    levels.minFilter = LinearMipmapLinearFilter;
    return levels;
  };

  it('counts the levels of the texture the sampler reads', () => {
    const node = texture(new DataTexture(new Uint8Array(4), 1, 1)) as unknown as TextureNode;
    const count = levelCountOf(node) as unknown as { value: number };
    node.value = mipmapped();
    expect(count.value).toBe(3);
  });

  it('counts the levels of the window of a windowed texture', () => {
    const windowed = Object.assign(flat(), {
      windowSize: () => ivec2(7, 5),
      windowLevelCount: () => int(37),
      lastReadLevel: () => float(36),
    });

    expect(glslOf('textureQueryLevels(sampler2D)', [windowed])).toContain('37');
  });

  it('takes the level of detail from the scaled derivatives of the coordinate', () => {
    const glsl = glslOf('textureQueryLod(sampler2D,vec2)', [texture(mipmapped()) as unknown as Node, uv()]);
    expect([/dFdx\(/.test(glsl), /dFdy\(/.test(glsl), /log2\(/.test(glsl)]).toEqual([true, true, true]);
  });
});

describe('builtInCall of a read through a scene sampler', () => {
  /** A `sampler2D` uniform of a spatial material, under `filter`. */
  function sceneSampler(filter: string, readsSceneSamplers = true): Node {
    const declaration = treeOf(`uniform sampler2D s : ${filter};`).uniforms[0]!;
    const context = {
      defaults: SAMPLER_DEFAULTS.spatial!,
      sampling: GODOT_SAMPLING,
      usesLinearColors: false,
      readsSceneSamplers,
    };
    return new SamplerBinding(declaration, context).value as unknown as Node;
  }

  it("adds the viewport's mipmap bias to a fragment read, as Godot's scene sampler carries it", () => {
    const glsl = glslOf('texture(sampler2D,vec2)', [sceneSampler('filter_linear_mipmap'), uv()]);
    expect(glsl).toMatch(/texture\( nodeUniform\d+, .*, viewportMipmapBias \)/);
  });

  it('adds the bias to the level of an explicit-level read', () => {
    const glsl = glslOf('textureLod(sampler2D,vec2,float)', [
      sceneSampler('filter_linear_mipmap'),
      uv(),
      lod(),
    ]);
    expect(glsl).toMatch(/textureLod\(.*\( 1\.5 \+ viewportMipmapBias \)/);
  });

  it('scales the gradients of a gradient read by 2 to the bias', () => {
    const glsl = glslOf('textureGrad(sampler2D,vec2,vec2,vec2)', [
      sceneSampler('filter_linear_mipmap'),
      uv(),
      vec2(0.1, 0) as unknown as Node,
      vec2(0, 0.1) as unknown as Node,
    ]);
    expect(glsl).toContain('exp2( viewportMipmapBias )');
  });

  it('reads at the bias as its level in the vertex stage, which takes no bias argument', () => {
    const operands = [sceneSampler('filter_linear_mipmap'), uv()];
    const read = builtInCall('texture', instruction('texture(sampler2D,vec2)')!, operands);
    expect(generatedVertexShader((read as unknown as { xyz: Node }).xyz)).toMatch(
      /textureLod\(.*viewportMipmapBias/
    );
  });

  it('adds no bias to a sampler with no mipmaps, whose reads have one level', () => {
    expect(glslOf('texture(sampler2D,vec2)', [sceneSampler('filter_linear'), uv()])).not.toContain(
      'viewportMipmapBias'
    );
  });

  it('adds no bias to a sampler of a shader that reads the default samplers, as a canvas item does', () => {
    const read = sceneSampler('filter_linear_mipmap', false);
    expect(glslOf('texture(sampler2D,vec2)', [read, uv()])).not.toContain('viewportMipmapBias');
  });
});
