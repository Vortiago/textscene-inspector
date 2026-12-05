import { describe, expect, it } from 'vitest';
import { CubeTexture, Data3DTexture, DataArrayTexture, DataTexture, type Texture } from 'three';
import { int, vec2 } from 'three/tsl';
import { NodeFrame } from 'three/webgpu';
import type { TextureKind } from '../language/types.js';
import { recordingRenderer } from './levelUpload.testkit.js';
import { samplerNodeOf, shaderUvTexture } from './samplerNodes.js';
import { TextureCopies } from './textureCopies.js';

const TEXTURES: Readonly<Record<TextureKind, () => Texture>> = {
  flat: () => new DataTexture(new Uint8Array(4), 1, 1),
  layers: () => new DataArrayTexture(new Uint8Array(4), 1, 1, 1),
  cubes: () => new DataArrayTexture(new Uint8Array(24), 1, 1, 6),
  volume: () => new Data3DTexture(new Uint8Array(4), 1, 1, 1),
  cube: () => new CubeTexture(),
};

/** A frame as three's nodes handler counts it: `renderId` moves at each draw, `frameId` at each render. */
function rendering(): NodeFrame {
  const frame = new NodeFrame();
  frame.renderer = {} as never;
  // Past the zero a node's update map starts at (`NodeFrame.js:136`), so the first update runs.
  frame.frameId = 1;
  return frame;
}

describe('samplerNodeOf', () => {
  it.each(Object.keys(TEXTURES) as TextureKind[])('follows the copy of a %s before each render', (kind) => {
    const source = TEXTURES[kind]();
    const copy = new TextureCopies('as stored', () => undefined).copyOf(source);
    const node = samplerNodeOf(kind, copy);
    const frame = rendering();
    frame.updateNode(node);
    const before = copy.version;
    source.needsUpdate = true;
    frame.frameId += 1;
    frame.updateNode(node);
    expect(copy.version).toBe(before + 1);
  });

  it.each(Object.keys(TEXTURES) as TextureKind[])(
    'follows the copy of a %s once a render, not each draw',
    (kind) => {
      const source = TEXTURES[kind]();
      const copy = new TextureCopies('as stored', () => undefined).copyOf(source);
      const node = samplerNodeOf(kind, copy);
      const frame = rendering();
      frame.updateNode(node);
      const before = copy.version;
      source.needsUpdate = true;
      frame.renderId += 1;
      frame.updateNode(node);
      expect(copy.version).toBe(before);
    }
  );

  // A volume or a cube ignores three's matrix (r187 `Texture3DNode.js:115`, `CubeTextureNode.js:99`).
  it.each(['flat', 'layers', 'cubes'] as const)('reads a %s at the UV the shader gives', (kind) => {
    expect(samplerNodeOf(kind, TEXTURES[kind]()).updateMatrix).toBe(false);
  });

  it('reads at the UV the shader gives from a node three derives for a level', () => {
    expect(samplerNodeOf('flat', TEXTURES.flat()).level(int(1)).updateMatrix).toBe(false);
  });

  it('follows the copy from a node three derives for a level', () => {
    const source = TEXTURES.flat();
    const copy = new TextureCopies('as stored', () => undefined).copyOf(source);
    const derived = samplerNodeOf('flat', copy).level(int(1));
    const before = copy.version;
    source.needsUpdate = true;
    derived.update({ renderer: {} } as unknown as NodeFrame);
    expect(copy.version).toBe(before + 1);
  });

  it.each(['layers', 'volume'] as const)('uploads every level of a %s before each render', (kind) => {
    const source = TEXTURES[kind]() as DataArrayTexture | Data3DTexture;
    source.mipmaps = [1, 1].map(() => ({ data: new Uint8Array(4), width: 1, height: 1, depth: 1 })) as never;
    const copy = new TextureCopies('as stored', () => undefined).copyOf(source);
    const { copies, renderer } = recordingRenderer();
    samplerNodeOf(kind, copy).update({ renderer } as unknown as NodeFrame);
    expect(copies.map(({ level }) => level)).toEqual([1]);
  });
});

describe('shaderUvTexture', () => {
  it('reads a fixed texture at the UV the shader gives, with no matrix three updates each draw', () => {
    expect(shaderUvTexture(TEXTURES.flat()).sample(vec2(0.5, 0.5)).updateMatrix).toBe(false);
  });

  it('reads a level three derives at the UV the shader gives', () => {
    expect(shaderUvTexture(TEXTURES.flat()).level(int(1)).updateMatrix).toBe(false);
  });

  it('keeps the texture it was given, which it never swaps for a copy', () => {
    const value = TEXTURES.flat();

    expect(shaderUvTexture(value).value).toBe(value);
  });
});
