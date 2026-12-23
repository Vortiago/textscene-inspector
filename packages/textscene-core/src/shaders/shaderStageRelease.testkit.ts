import type * as THREE from 'three';

/** Disposes `material`, and gives what three reads there: `true` where it drops the shader stages. */
export function readAtDispose(material: THREE.Material & { isShaderMaterial?: boolean }) {
  const read: (boolean | undefined)[] = [];
  material.addEventListener('dispose', () => read.push(material.isShaderMaterial));
  material.dispose();
  return read;
}
