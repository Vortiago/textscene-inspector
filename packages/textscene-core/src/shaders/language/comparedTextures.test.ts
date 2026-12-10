import { describe, expect, it } from 'vitest';
import { DataTexture } from 'three';
import { float, texture, vec2, vec4 } from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { generatedFragmentShader } from '../generatedShader.testkit.js';
import { comparedTextureOf } from './comparedTextures.js';

describe('comparedTextureOf', () => {
  it("reads the atlas's rows in the order a pass stores them, without three's WebGL flip", () => {
    const template = texture(new DataTexture(new Uint8Array(4), 1, 1)) as unknown as TextureNode;
    const twin = comparedTextureOf(template);
    generatedFragmentShader(
      vec4(twin.sample(vec2(0.25, 0.75)).compare(float(0.5) as never) as never) as unknown as Node
    );

    const flip = (twin as unknown as { _flipYUniform: { value: boolean; updateType: string } })._flipYUniform;
    expect([flip.value, flip.updateType]).toEqual([false, 'none']);
  });

  it('compares at level 0 with zero gradients, which ANGLE writes as SampleCmpLevelZero on D3D11', () => {
    const template = texture(new DataTexture(new Uint8Array(4), 1, 1)) as unknown as TextureNode;
    const twin = comparedTextureOf(template);

    const glsl = generatedFragmentShader(
      vec4(twin.sample(vec2(0.25, 0.75)).compare(float(0.5) as never) as never) as unknown as Node
    );

    expect(glsl).toMatch(/textureGrad\( \w+, vec3\( .+, 0\.5 \), vec2\( 0\.0 \), vec2\( 0\.0 \) \)/);
  });

  it("keeps two textures' compared reads as two samplers while neither has a depth bound", () => {
    const reads = [1, 2].map(() => {
      const template = texture(new DataTexture(new Uint8Array(4), 1, 1)) as unknown as TextureNode;
      return comparedTextureOf(template)
        .sample(vec2(0.25, 0.75))
        .compare(float(0.5) as never);
    });

    const glsl = generatedFragmentShader(vec4(reads[0]!.add(reads[1]!) as never) as unknown as Node);

    expect(glsl.match(/uniform sampler2DShadow/g)).toHaveLength(2);
  });

  it('reads at the UV the shader gives, with no texture matrix three updates each draw', () => {
    const template = texture(new DataTexture(new Uint8Array(4), 1, 1)) as unknown as TextureNode;

    expect(comparedTextureOf(template).sample(vec2(0.25, 0.75)).updateMatrix).toBe(false);
  });
});
