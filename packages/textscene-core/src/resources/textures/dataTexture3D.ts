import * as THREE from 'three';
import { uploadedTexels } from './halfFloatTexels';

/** Single-channel or RGBA texels, slice after slice, rows from the top. */
type Texture3DFormat = typeof THREE.RedFormat | typeof THREE.RGBAFormat;

/** Bytes upload as unsigned normalised, and floats and half-float bits as half floats. */
export function dataTexture3D(
  texels: Uint8Array | Uint16Array | Float32Array,
  width: number,
  height: number,
  depth: number,
  format: Texture3DFormat
): THREE.Data3DTexture {
  const texture = new THREE.Data3DTexture(uploadedTexels(texels), width, height, depth);
  texture.format = format;
  texture.type = texels instanceof Uint8Array ? THREE.UnsignedByteType : THREE.HalfFloatType;
  texture.colorSpace = THREE.NoColorSpace;
  // The fog samples a density texture linear and clamped (`environment/fog.cpp:259-260`).
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}
