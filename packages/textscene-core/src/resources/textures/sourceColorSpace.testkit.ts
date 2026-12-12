import * as THREE from 'three';

/** The colour space a colour slot reads `texture` in. Retags it sRGB, as R3F does, and reads what holds. */
export function sourceColorSpace(texture: THREE.Texture): THREE.ColorSpace {
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture.colorSpace as THREE.ColorSpace;
}
