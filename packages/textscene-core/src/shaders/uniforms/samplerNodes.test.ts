import { describe, expect, it } from 'vitest';
import { CubeTexture, Data3DTexture, DataArrayTexture, DataTexture } from 'three';
import { int } from 'three/tsl';
import { NodeFrame } from 'three/webgpu';
import { recordingRenderer } from './levelUpload.testkit.js';
import { samplerNodeOf } from './samplerNodes.js';
import { TextureCopies } from './textureCopies.js';

const TEXTURES = {
  sampler2D: () => new DataTexture(new Uint8Array(4), 1, 1),
  sampler2DArray: () => new DataArrayTexture(new Uint8Array(4), 1, 1, 1),
  samplerCubeArray: () => new DataArrayTexture(new Uint8Array(24), 1, 1, 6),
  sampler3D: () => new Data3DTexture(new Uint8Array(4), 1, 1, 1),
  samplerCube: () => new CubeTexture(),
};
const SAMPLERS = Object.keys(TEXTURES) as (keyof typeof TEXTURES)[];

/** A frame as three's nodes handler counts it: `renderId` moves at each draw, `frameId` at each render. */
function rendering(): NodeFrame {
  const frame = new NodeFrame();
  frame.renderer = {} as never;
  // Past the zero a node's update map starts at (`NodeFrame.js:136`), so the first update runs.
  frame.frameId = 1;
  return frame;
}

describe('samplerNodeOf', () => {
  it.each(SAMPLERS)('follows the copy of a %s before each render', (declared) => {
    const source = TEXTURES[declared]();
    const copy = new TextureCopies('as stored', () => undefined).copyOf(source);
    const node = samplerNodeOf(declared, copy);
    const frame = rendering();
    frame.updateNode(node);
    const before = copy.version;
    source.needsUpdate = true;
    frame.frameId += 1;
    frame.updateNode(node);
    expect(copy.version).toBe(before + 1);
  });

  it.each(SAMPLERS)('follows the copy of a %s once a render, not each draw', (declared) => {
    const source = TEXTURES[declared]();
    const copy = new TextureCopies('as stored', () => undefined).copyOf(source);
    const node = samplerNodeOf(declared, copy);
    const frame = rendering();
    frame.updateNode(node);
    const before = copy.version;
    source.needsUpdate = true;
    frame.renderId += 1;
    frame.updateNode(node);
    expect(copy.version).toBe(before);
  });

  // A volume or a cube ignores three's matrix (r187 `Texture3DNode.js:115`, `CubeTextureNode.js:99`).
  it.each(['sampler2D', 'sampler2DArray', 'samplerCubeArray'] as const)(
    'reads a %s at the UV the shader gives',
    (declared) => {
      expect(samplerNodeOf(declared, TEXTURES[declared]()).updateMatrix).toBe(false);
    }
  );

  it('reads at the UV the shader gives from a node three derives for a level', () => {
    expect(samplerNodeOf('sampler2D', TEXTURES.sampler2D()).level(int(1)).updateMatrix).toBe(false);
  });

  it('follows the copy from a node three derives for a level', () => {
    const source = TEXTURES.sampler2D();
    const copy = new TextureCopies('as stored', () => undefined).copyOf(source);
    const derived = samplerNodeOf('sampler2D', copy).level(int(1));
    const before = copy.version;
    source.needsUpdate = true;
    derived.update({ renderer: {} } as unknown as NodeFrame);
    expect(copy.version).toBe(before + 1);
  });

  it.each(['sampler2DArray', 'sampler3D'] as const)(
    'uploads every level of a %s before each render',
    (declared) => {
      const source = TEXTURES[declared]() as DataArrayTexture | Data3DTexture;
      source.mipmaps = [1, 1].map(() => ({
        data: new Uint8Array(4),
        width: 1,
        height: 1,
        depth: 1,
      })) as never;
      const copy = new TextureCopies('as stored', () => undefined).copyOf(source);
      const { copies, renderer } = recordingRenderer();
      samplerNodeOf(declared, copy).update({ renderer } as unknown as NodeFrame);
      expect(copies.map(({ level }) => level)).toEqual([1]);
    }
  );
});
