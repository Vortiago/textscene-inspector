import { describe, expect, it } from 'vitest';
import {
  DataArrayTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  RedFormat,
  RGFormat,
  RGBFormat,
  RGBAFormat,
} from 'three';
import { texture, vec2, vec4 } from 'three/tsl';
import { NodeFrame, NodeMaterial, type Node, type TextureNode } from 'three/webgpu';
import { builtProgram, oneBackendBuilds } from '../generatedShader.testkit.js';
import { CubeArrayReadNode } from './cubeArray.js';
import { texelChannels } from './textureBuiltNode.js';
import { CONSTRUCTORS, floatNode } from './emitConstant.js';

describe('a four-channel texel', () => {
  it.each([
    ['red', RedFormat, [0, 0, 1]],
    ['red and green', RGFormat, [0, 1]],
    ['RGB', RGBFormat, [1]],
    ['RGBA', RGBAFormat, []],
  ] as const)('matches the explicit GLSL expansion of %s', (_, format, missing) => {
    const value = new DataTexture(null, 1, 1, format);
    const sampler = texture(value) as unknown as TextureNode;
    const read = sampler.sample(vec2(0.25) as never) as unknown as Node;
    const explicit = new NodeMaterial();
    const actual = new NodeMaterial();
    explicit.fragmentNode = missing.length ? CONSTRUCTORS.vec4!(read, ...missing.map(floatNode)) : read;
    actual.fragmentNode = texelChannels(read, sampler);
    const build = oneBackendBuilds();
    expect(build(actual)).toEqual(build(explicit));
    actual.dispose();
    explicit.dispose();
    value.dispose();
  });
});

const cubesOf = (magFilter: number, minFilter: number) => {
  const cubes = new DataArrayTexture(new Uint8Array(4 * 6), 1, 1, 6);
  cubes.magFilter = magFilter as never;
  cubes.minFilter = minFilter as never;
  return cubes;
};

const disposalsAfterRebinding = (rebound: DataArrayTexture) => {
  const sampler = texture(cubesOf(LinearFilter, LinearFilter)) as unknown as TextureNode;
  const read = new CubeArrayReadNode(sampler, vec4(1, 0, 0, 0) as unknown as Node, {
    kind: 'explicit',
    level: vec4(0).x as unknown as Node,
  });
  const material = new NodeMaterial();
  material.fragmentNode = read as unknown as Node;
  builtProgram(material);
  sampler.value = rebound;
  let disposals = 0;
  material.addEventListener('dispose', () => disposals++);
  const frame = new NodeFrame();
  frame.material = material;
  read.update(frame);
  return disposals;
};

// A cube array read builds its filter into the program, which three keys apart from a function body.
describe('a node built from its bound texture', () => {
  it('disposes the material when the bound texture needs another program', () => {
    expect(disposalsAfterRebinding(cubesOf(NearestFilter, LinearFilter))).toBe(1);
  });

  it('keeps the material while the bound texture builds the same program', () => {
    expect(disposalsAfterRebinding(cubesOf(LinearFilter, LinearFilter))).toBe(0);
  });

  it('reads one level, as the same program, under a mipmap filter over a texture with no levels', () => {
    expect(disposalsAfterRebinding(cubesOf(LinearFilter, LinearMipmapLinearFilter))).toBe(0);
  });
});
