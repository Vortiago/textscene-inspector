import { DataArrayTexture } from 'three';
import { vec2 } from 'three/tsl';
import { describe, expect, it } from 'vitest';
import { skyLayersTextureNode } from './radianceTextureNode.js';

describe('skyLayersTextureNode', () => {
  it('reads at the UV the shader gives, with no texture matrix three updates each draw', () => {
    const layers = skyLayersTextureNode(new DataArrayTexture(new Uint8Array(4), 1, 1, 1));

    expect(layers.sample(vec2(0.5, 0.5)).updateMatrix).toBe(false);
  });
});
