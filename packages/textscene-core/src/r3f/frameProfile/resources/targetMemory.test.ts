import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { targetMemory } from './targetMemory.js';

function memoryOf(...targets: THREE.WebGLRenderTarget[]) {
  return targetMemory(targets, 4);
}

describe('targetMemory', () => {
  it('accounts for a named float target and its depth texture', () => {
    const target = new THREE.WebGLRenderTarget(16, 8, {
      type: THREE.FloatType,
      depthTexture: new THREE.DepthTexture(16, 8, THREE.UnsignedShortType),
    });
    target.texture.name = 'Scene colour';

    const { targets, targetBytes } = memoryOf(target);

    expect(targetBytes).toBe(16 * 8 * (16 + 2));
    expect(targets).toMatchObject([
      {
        name: 'Scene colour',
        width: 16,
        height: 8,
        layers: 1,
        samples: 0,
        colours: [{ format: 'RGBA32F', bytes: 16 * 8 * 16 }],
        depth: { format: 'DEPTH_COMPONENT16', bytes: 16 * 8 * 2 },
        bytes: targetBytes,
      },
    ]);
  });

  it('counts every colour attachment and the packed depth and stencil buffer', () => {
    const target = new THREE.WebGLRenderTarget(3, 4, { count: 2, stencilBuffer: true });
    target.textures[1]!.format = THREE.RedFormat;
    target.textures[1]!.type = THREE.HalfFloatType;
    const { targets, targetBytes } = memoryOf(target);

    expect(targetBytes).toBe(3 * 4 * (4 + 2 + 4));
    expect(targets[0]!.colours.map((item) => item.format)).toEqual(['RGBA8', 'R16F']);
    expect(targets[0]!.depth?.format).toBe('DEPTH24_STENCIL8');
  });

  it('uses the storage format when it differs from the source type', () => {
    const target = new THREE.WebGLRenderTarget(4, 8, { type: THREE.FloatType, depthBuffer: false });
    target.texture.internalFormat = 'RGBA16F';

    expect(memoryOf(target).targetBytes).toBe(4 * 8 * 8);
  });

  it('counts the depth texture shared by two targets once in the total', () => {
    const depthTexture = new THREE.DepthTexture(4, 4, THREE.FloatType);
    const a = new THREE.WebGLRenderTarget(4, 4, { depthTexture });
    const b = new THREE.WebGLRenderTarget(4, 4, { depthTexture });

    const { targets, targetBytes } = memoryOf(a, b);

    expect(targets.map((target) => target.bytes)).toEqual([128, 128]);
    expect(targetBytes).toBe(192);
  });

  it('counts all cube faces and their generated mip levels', () => {
    const target = new THREE.WebGLCubeRenderTarget(4, { depthBuffer: false, generateMipmaps: true });

    expect(memoryOf(target).targetBytes).toBe(6 * (16 + 4 + 1) * 4);
  });

  it('shrinks volume depth and keeps array layers at each mip', () => {
    const volume = new THREE.WebGL3DRenderTarget(8, 4, 4, { depthBuffer: false });
    const array = new THREE.WebGLArrayRenderTarget(8, 4, 4, { depthBuffer: false });
    volume.texture.generateMipmaps = true;
    array.texture.generateMipmaps = true;

    expect(memoryOf(volume).targetBytes).toBe((128 + 16 + 2 + 1) * 4);
    expect(memoryOf(array).targetBytes).toBe(4 * (32 + 8 + 2 + 1) * 4);
  });

  it('adds capped multisample storage to the resolved attachments', () => {
    const target = new THREE.WebGLRenderTarget(8, 8, { samples: 8 });
    const { targets, targetBytes } = memoryOf(target);

    expect(targets[0]!.samples).toBe(4);
    expect(targetBytes).toBe(8 * 8 * (4 + 4) * (1 + 4));
  });

  it('keeps a cube single sampled even when the target requests multisampling', () => {
    const cube = new THREE.WebGLCubeRenderTarget(8, { samples: 4 });
    expect(memoryOf(cube).targets[0]).toMatchObject({ samples: 0, bytes: 8 * 8 * 6 * 8 });
  });

  it('counts only the separate depth renderbuffer when multisampling directly to a texture', () => {
    const target = new THREE.WebGLRenderTarget(8, 4, { samples: 4 });
    const direct = () => targetMemory([target], 4, { rendersToTexture: () => true });
    expect(direct().targetBytes).toBe(8 * 4 * (4 + 4 * 4));
    target.depthTexture = new THREE.DepthTexture(8, 4, THREE.FloatType);
    expect(direct().targetBytes).toBe(8 * 4 * (4 + 4));
  });

  it('leaves an unknown format unpriced and shows the other attachments', () => {
    const target = new THREE.WebGLRenderTarget(4, 4);
    target.texture.internalFormat = 'OTHER' as THREE.PixelFormatGPU;
    const { targets, targetBytes } = memoryOf(target);

    expect(targetBytes).toBeNull();
    expect(targets[0]).toMatchObject({ bytes: null, depth: { bytes: 64 } });
  });
});
