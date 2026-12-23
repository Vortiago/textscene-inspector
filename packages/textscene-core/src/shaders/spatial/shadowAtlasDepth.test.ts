import * as THREE from 'three';
import { texture, vec2, vec4 } from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { generatedFragmentShader } from '../generatedShader.testkit.js';
import { storedDepthOf } from '../language/storedDepthReads.js';
import {
  bindShadowAtlasColour,
  shadowAtlasNode,
  shadowKernelsOf,
  unboundShadowAtlasColour,
  type StoredDepthRead,
} from './shadowAtlasDepth.js';
import { DEFAULT_SHADOW_QUALITY, SHADOW_QUALITIES } from '../../godot/rendering/lights/softShadowKernel.js';

/** The fragment GLSL of one raw read of the atlas at a fixed UV. */
function rawReadGlsl(read: StoredDepthRead): string {
  const stored = storedDepthOf(shadowAtlasNode(read))!;
  return generatedFragmentShader(
    vec4(stored.read(vec2(0.25, 0.75) as unknown as Node) as never) as unknown as Node
  );
}

/** The colour texture node that `atlas`'s raw read samples. */
function colourOf(atlas: TextureNode): TextureNode {
  let colour: TextureNode | undefined;
  storedDepthOf(atlas)!
    .read(vec2(0.5, 0.5) as unknown as Node)
    .traverse((node) => {
      if ((node as TextureNode).isTextureNode) colour ??= node as TextureNode;
    });
  return colour!;
}

const count = (text: string, part: string) => text.split(part).length - 1;

describe('shadowAtlasNode', () => {
  it('reads the two bytes in one filtered sample for sampled', () => {
    const glsl = rawReadGlsl('sampled');
    expect([glsl.includes('256.0'), count(glsl, 'texelFetch')]).toEqual([true, 0]);
  });

  it('reads the float colour in one filtered sample for float', () => {
    const glsl = rawReadGlsl('float');
    expect([glsl.includes('256.0'), count(glsl, 'texelFetch')]).toEqual([false, 0]);
  });

  it('gives two atlases two samplers, though both start at the unbound colour', () => {
    const [directional, positional] = [shadowAtlasNode('fetched'), shadowAtlasNode('fetched')];
    const at = vec2(0.25, 0.75) as unknown as Node;
    const glsl = generatedFragmentShader(
      vec4(
        storedDepthOf(directional)!.read(at) as never,
        storedDepthOf(positional)!.read(at) as never,
        0,
        1
      ) as unknown as Node
    );
    expect(count(glsl, 'uniform sampler2D')).toBe(2);
  });

  it('filters four texels by hand for fetched (edge case)', () => {
    expect(count(rawReadGlsl('fetched'), 'texelFetch')).toBe(4);
  });
});

describe('bindShadowAtlasColour', () => {
  it("binds the colour the atlas's raw read samples", () => {
    const atlas = shadowAtlasNode('sampled');
    const colour = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    bindShadowAtlasColour(atlas, colour);

    expect(colourOf(atlas).value).toBe(colour);
  });

  it('binds the unbound colour while no atlas is drawn (edge case)', () => {
    const atlas = shadowAtlasNode('sampled');
    bindShadowAtlasColour(atlas, new THREE.DataTexture(new Uint8Array(4), 1, 1));
    bindShadowAtlasColour(atlas, undefined);

    expect(colourOf(atlas).value).toBe(unboundShadowAtlasColour());
  });

  it('leaves a texture that is no directional atlas as it is (error case)', () => {
    const own = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const plain = texture(own) as unknown as TextureNode;
    bindShadowAtlasColour(plain, new THREE.DataTexture(new Uint8Array(4), 1, 1));

    expect(plain.value).toBe(own);
  });
});

describe('unboundShadowAtlasColour', () => {
  it('is one texel, which a light with no shadow never reads', () => {
    const { width, height } = unboundShadowAtlasColour().image as { width: number; height: number };

    expect([width, height]).toEqual([1, 1]);
  });
});

describe('shadowKernelsOf', () => {
  it.each(SHADOW_QUALITIES.map((quality, level) => [level, quality] as const))(
    "builds quality %s's kernels at its own tap counts",
    (_, quality) => {
      const { soft, penumbra } = shadowKernelsOf(quality);
      expect([soft.length, penumbra.length]).toEqual([
        quality.softShadowSamples,
        quality.penumbraShadowSamples,
      ]);
    }
  );

  it('builds each row once, so every draw of a quality binds the same arrays', () => {
    expect(shadowKernelsOf(DEFAULT_SHADOW_QUALITY)).toBe(shadowKernelsOf(DEFAULT_SHADOW_QUALITY));
  });

  it('gives Hard no soft taps, as its filter takes one hardware sample (edge case)', () => {
    expect(shadowKernelsOf(SHADOW_QUALITIES[0]!).soft).toEqual([]);
  });
});
