import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { drawsTransmissionPass } from './transmissionPass.js';

const rendererInto = (target: THREE.WebGLRenderTarget | null) =>
  ({ getRenderTarget: () => target }) as unknown as THREE.WebGLRenderer;

/** The target three's transmission pass draws the opaque list into (r187 `WebGLRenderer.js:2029-2040`). */
const transmissionTarget = () =>
  new THREE.WebGLRenderTarget(1, 1, {
    generateMipmaps: true,
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearMipmapLinearFilter,
    samples: 4,
    resolveDepthBuffer: false,
  });

describe("three's transmission pass", () => {
  it('is drawing while the target is the one three makes for it', () => {
    expect(drawsTransmissionPass(rendererInto(transmissionTarget()))).toBe(true);
  });

  it('is not drawing into the drawing buffer', () => {
    expect(drawsTransmissionPass(rendererInto(null))).toBe(false);
  });

  it('is not drawing into a multisampled target that resolves its depth (edge case)', () => {
    const frame = new THREE.WebGLRenderTarget(1, 1, { samples: 4, generateMipmaps: true });

    expect(drawsTransmissionPass(rendererInto(frame))).toBe(false);
  });
});
