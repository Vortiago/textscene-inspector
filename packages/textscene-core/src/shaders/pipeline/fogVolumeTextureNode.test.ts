import { describe, expect, it } from 'vitest';
import { fogVolumeTextureNode } from './fogVolumeTextureNode.js';

describe('fogVolumeTextureNode', () => {
  it("reads the volume's rows as stored, so a fog pass's render target is not flipped", () => {
    const flip = (fogVolumeTextureNode() as unknown as { _flipYUniform: { value: boolean } })._flipYUniform;
    expect(flip.value).toBe(false);
  });
});
