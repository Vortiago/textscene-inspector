import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { frameDepthFormatOf } from './frameDepthFormat.js';

describe("the depth copy's format", () => {
  it("takes a float depth texture's own format, as a blit copies only between equal formats", () => {
    const target = new THREE.WebGLRenderTarget(1, 1);
    target.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType);

    expect(frameDepthFormatOf(target)).toEqual({ type: THREE.FloatType, format: THREE.DepthFormat });
  });

  it("takes three's 24-bit depth with stencil for a target with a stencil buffer", () => {
    const target = new THREE.WebGLRenderTarget(1, 1, { stencilBuffer: true });

    expect(frameDepthFormatOf(target)).toEqual({
      type: THREE.UnsignedInt248Type,
      format: THREE.DepthStencilFormat,
    });
  });

  it("takes three's 24-bit depth for a target without a stencil buffer", () => {
    expect(frameDepthFormatOf(new THREE.WebGLRenderTarget(1, 1))).toEqual({
      type: THREE.UnsignedIntType,
      format: THREE.DepthFormat,
    });
  });
});
