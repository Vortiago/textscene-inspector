import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BlurredLevels, fitWithLevels } from './blurredLevels';

describe('BlurredLevels', () => {
  it('builds nothing while the node passes load, as a group with mipmaps draws before them', () => {
    const target = new THREE.WebGLRenderTarget(1, 1);
    fitWithLevels(target, 64, 64, target.texture);
    const loading = {} as THREE.WebGLRenderer;
    const build = () =>
      new BlurredLevels().build(loading, target, target.texture, { x: 0, y: 0, width: 64, height: 64 });
    expect(build).not.toThrow();
  });
});
