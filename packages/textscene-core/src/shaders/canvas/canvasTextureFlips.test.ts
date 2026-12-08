import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { texture as textureNode } from 'three/tsl';
import type { Node, TextureNode, UniformNode } from 'three/webgpu';
import { generatedFragmentShader, generatedMaterialProgram } from '../generatedShader.testkit.js';
import { flipWordOf, type FlippedTextures } from './canvasTextureFlips.js';
import { specialiseCanvasDraw, transpileCanvasItem } from './transpileCanvas.js';
import { DEFAULT_CANVAS_SHADER } from '../../godot/rendering/defaultCanvasShader.js';

const image = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
const renderTarget = () => new THREE.WebGLRenderTarget(1, 1).texture;

const images = (): FlippedTextures => ({
  color_texture: image(),
  normal_texture: image(),
  specular_texture: image(),
});

describe('flipWordOf', () => {
  it('sets no bit for textures WebGL stores top-down', () => {
    expect(flipWordOf({ ...images(), atlas_texture: image() })).toBe(0);
  });

  it.each([
    ['color_texture', 0b1],
    ['normal_texture', 0b10],
    ['specular_texture', 0b100],
    ['atlas_texture', 0b1000],
  ] as const)('sets the bit of a render target bound as %s', (name, word) => {
    expect(flipWordOf({ ...images(), [name]: renderTarget() })).toBe(word);
  });

  it('sets no atlas bit for a batch with no light (edge case)', () => {
    expect(flipWordOf({ ...images(), atlas_texture: undefined })).toBe(0);
  });
});

/** three's own flip of `texture`, as its per-object uniform computes it before a draw. */
function threesFlip(texture: THREE.Texture): boolean {
  const node = textureNode(texture) as unknown as TextureNode;
  generatedFragmentShader(node as unknown as Node);
  const flip = (node as unknown as { _flipYUniform: UniformNode<'bool', boolean> })._flipYUniform;
  flip.update({} as never);
  return flip.value;
}

describe("flipWordOf against three's flip", () => {
  it.each([
    ['an image', image],
    ['a render target', renderTarget],
    ['a depth texture', () => new THREE.DepthTexture(1, 1)],
    ['a framebuffer texture', () => new THREE.FramebufferTexture(1, 1)],
  ])("flips %s as three's r187 TextureNode does", (_, make) => {
    const texture = make();
    expect(flipWordOf({ ...images(), color_texture: texture }) === 1).toBe(threesFlip(texture));
  });
});

describe('readFlipsFromParams', () => {
  it('flips each template texture by its own bit of pad0, the light atlas by bit 3', () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
    specialiseCanvasDraw(draw, { useLighting: true });

    const { fragment } = generatedMaterialProgram(draw.material);

    const masks = [...fragment.matchAll(/& (\d+)u \) != 0u/g)].map(([, mask]) => Number(mask));
    expect(new Set(masks)).toEqual(new Set([1, 2, 4, 8]));
  });
});
