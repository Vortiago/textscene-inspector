import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** The step in which three's `WebGLNodesHandler` first sees a material that builds a program. */
export interface BuildHook {
  build(material: THREE.Material, object: THREE.Object3D, parameters: unknown): void;
}

/**
 * A material three keeps after its dispose leads to its last object, and so to a whole closed scene.
 * @notPerFrame a renderer installs its release once
 */
export function releaseShaderStages(handler: BuildHook): void {
  const build = handler.build.bind(handler);
  handler.build = (material, object, parameters) => {
    disposesAsShaderMaterial(material);
    build(material, object, parameters);
  };
}

/** three drops the stages of a disposed `ShaderMaterial` alone (r187 `WebGLRenderer.js:1188`). */
const disposesAsShaderMaterial = perObject((material: THREE.Material) => {
  const dispose = material.dispose.bind(material);
  // Not enumerable: `NodeMaterial.copy` would hand a copy this material's own dispose.
  Object.defineProperty(material, 'dispose', {
    configurable: true,
    writable: true,
    value: () => {
      const read = material as { isShaderMaterial?: boolean };
      const { isShaderMaterial } = read;
      read.isShaderMaterial = true;
      try {
        dispose();
      } finally {
        read.isShaderMaterial = isShaderMaterial;
      }
    },
  });
  return true;
});
