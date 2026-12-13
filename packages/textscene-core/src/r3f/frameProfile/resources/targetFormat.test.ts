import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { depthStorage } from '../../offscreen/targetStorage.js';
import { colourFormat, storageBytes } from './targetFormat.js';

describe('colourFormat', () => {
  it.each([
    [THREE.RGBFormat, THREE.UnsignedInt101111Type, 'R11F_G11F_B10F', 4],
    [THREE.RGBFormat, THREE.UnsignedInt5999Type, 'RGB9_E5', 4],
    [THREE.RGBAFormat, THREE.UnsignedShort4444Type, 'RGBA4', 2],
    [THREE.RGBAFormat, THREE.UnsignedShort5551Type, 'RGB5_A1', 2],
    [THREE.RedFormat, THREE.FloatType, 'R32F', 4],
    [THREE.RGFormat, THREE.HalfFloatType, 'RG16F', 4],
    [THREE.RGBAIntegerFormat, THREE.ShortType, 'RGBA16I', 8],
    [THREE.RedIntegerFormat, THREE.UnsignedIntType, 'R32UI', 4],
  ] as const)('maps format %s and type %s to %s', (format, type, label, bytes) => {
    const texture = new THREE.Texture();
    texture.format = format;
    texture.type = type;
    expect(colourFormat(texture)).toBe(label);
    expect(storageBytes(label, 7)).toBe(7 * bytes);
  });

  it('checks the transfer of the colour space', () => {
    const texture = new THREE.Texture();
    const transfer = vi.spyOn(THREE.ColorManagement, 'getTransfer').mockReturnValueOnce(THREE.SRGBTransfer);
    try {
      expect(colourFormat(texture)).toBe('SRGB8_ALPHA8');
    } finally {
      transfer.mockRestore();
    }
  });

  it('needs a normalized texture and extension to select 16-bit normalized storage', () => {
    const texture = new THREE.Texture();
    texture.type = THREE.ShortType;
    expect(storageBytes(colourFormat(texture, true), 1)).toBeNull();
    texture.normalized = true;
    expect(storageBytes(colourFormat(texture, false), 1)).toBeNull();
    expect(colourFormat(texture, true)).toBe('RGBA16_SNORM');
    texture.type = THREE.UnsignedShortType;
    expect(colourFormat(texture, true)).toBe('RGBA16');
  });

  it.each([THREE.FloatType, THREE.HalfFloatType, THREE.UnsignedByteType] as const)(
    'leaves RGB unsized with type %s unless given an explicit format',
    (type) => {
      const texture = new THREE.Texture();
      texture.format = THREE.RGBFormat;
      texture.type = type;
      expect(colourFormat(texture)).toBe('RGB');
      texture.internalFormat = 'RGB8';
      expect(colourFormat(texture)).toBe('RGB8');
    }
  );
});

describe('depthStorage', () => {
  it('uses 24-bit depth by default', () => {
    expect(depthStorage(new THREE.WebGLRenderTarget())).toBe('DEPTH_COMPONENT24');
    expect(depthStorage(new THREE.WebGLRenderTarget(2, 2, { stencilBuffer: true }))).toBe('DEPTH24_STENCIL8');
  });

  it('follows the depth texture format and type', () => {
    const depthTexture = new THREE.DepthTexture(4, 4, THREE.FloatType);
    const target = new THREE.WebGLRenderTarget(4, 4, { depthTexture });
    expect(depthStorage(target)).toBe('DEPTH_COMPONENT32F');
    depthTexture.format = THREE.DepthStencilFormat;
    expect(depthStorage(target)).toBe('DEPTH32F_STENCIL8');
  });
});

describe('storageBytes', () => {
  it('counts words of depth and stencil and honours zero texels', () => {
    expect(storageBytes('DEPTH_COMPONENT24', 3)).toBe(12);
    expect(storageBytes('DEPTH32F_STENCIL8', 3)).toBe(24);
    expect(storageBytes('RG8', 0)).toBe(0);
  });

  it.each(['RGB', 'constructor', 'R12F', 'unknown'])('marks %s as unknown', (format) => {
    expect(storageBytes(format, 1)).toBeNull();
  });
});
