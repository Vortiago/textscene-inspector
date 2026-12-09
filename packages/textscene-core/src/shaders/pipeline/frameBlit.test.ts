import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { frameSourceOf } from './frameBlit.js';

const sampled = {} as WebGLFramebuffer;
const single = {} as WebGLFramebuffer;

function rendererDrawingInto(target: THREE.WebGLRenderTarget | null, antialias = false): THREE.WebGLRenderer {
  const framebuffers = { __webglFramebuffer: single, __webglMultisampledFramebuffer: sampled };
  return {
    getRenderTarget: () => target,
    getActiveMipmapLevel: () => 0,
    getContext: () => ({ getContextAttributes: () => ({ antialias }) }),
    properties: { get: () => (target?.samples ? framebuffers : { __webglFramebuffer: single }) },
  } as unknown as THREE.WebGLRenderer;
}

describe('the frame source', () => {
  it("reads a multisampled target's sampled framebuffer", () => {
    const source = frameSourceOf(rendererDrawingInto(new THREE.WebGLRenderTarget(1, 1, { samples: 4 })));
    expect(source).toEqual({ framebuffer: sampled, isMultisampled: true });
  });

  it("reads a single-sampled target's framebuffer", () => {
    const source = frameSourceOf(rendererDrawingInto(new THREE.WebGLRenderTarget(1, 1)));
    expect(source).toEqual({ framebuffer: single, isMultisampled: false });
  });

  it("reads the canvas, multisampled by its context's antialias (edge case)", () => {
    expect(frameSourceOf(rendererDrawingInto(null, true))).toEqual({
      framebuffer: null,
      isMultisampled: true,
    });
  });

  it('reads the drawn level of a target three gives a framebuffer per mip level (edge case)', () => {
    const levelOne = {} as WebGLFramebuffer;
    const renderer = {
      getRenderTarget: () => new THREE.WebGLRenderTarget(1, 1),
      getActiveMipmapLevel: () => 1,
      properties: { get: () => ({ __webglFramebuffer: [single, levelOne] }) },
    } as unknown as THREE.WebGLRenderer;
    expect(frameSourceOf(renderer).framebuffer).toBe(levelOne);
  });

  it('reads the drawn face of a cube target, as three binds it (edge case)', () => {
    const faces = [0, 1, 2, 3, 4, 5].map(() => ({}) as WebGLFramebuffer);
    const renderer = {
      getRenderTarget: () => new THREE.WebGLCubeRenderTarget(1),
      getActiveCubeFace: () => 3,
      getActiveMipmapLevel: () => 0,
      properties: { get: () => ({ __webglFramebuffer: faces }) },
    } as unknown as THREE.WebGLRenderer;
    expect(frameSourceOf(renderer).framebuffer).toBe(faces[3]);
  });
});
