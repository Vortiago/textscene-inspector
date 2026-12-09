import * as THREE from 'three';
import type { PrepassDraw } from './depthPrepass.js';

/** Written only by `setSeparateSpecularDraw`, and cleared of each material as it is disposed. */
const separateSpecularDraws = new Map<THREE.Material, PrepassDraw>();

function forget(this: THREE.Material): void {
  separateSpecularDraws.delete(this);
  this.removeEventListener('dispose', forget);
}

/** Sets how the scattering pass draws the specular light of `material`'s surfaces: null keeps them out. */
export function setSeparateSpecularDraw(material: THREE.Material, draw: PrepassDraw | null): void {
  if (!draw) return void forget.call(material);
  separateSpecularDraws.set(material, draw);
  material.addEventListener('dispose', forget);
}

/** The draw its maker set, null for a material no maker set one for. @perFrame */
export const separateSpecularDrawOf = (material: THREE.Material): PrepassDraw | null =>
  separateSpecularDraws.get(material) ?? null;

/** Whether a live material draws a separate specular, so a frame with none walks no scene. @perFrame */
export const drawsSeparateSpecular = (): boolean => separateSpecularDraws.size > 0;

/**
 * Runs `draw` over the frame's depth, which `material`'s colour pass wrote, so an equal depth passes.
 * @perFrame
 */
export function drawOverFrameDepth(material: THREE.Material, draw: () => void): void {
  const { depthFunc, depthWrite, depthTest } = material;
  material.depthFunc = THREE.LessEqualDepth;
  material.depthWrite = false;
  material.depthTest = true;
  try {
    draw();
  } finally {
    material.depthFunc = depthFunc;
    material.depthWrite = depthWrite;
    material.depthTest = depthTest;
  }
}
