import { useEffect, useState } from 'react';
import type * as THREE from 'three';

/**
 * The count of WebGL context restores, a dependency for work that a lost context undoes.
 * @canonical Count WebGL context restores
 */
export function useContextRestores(gl: THREE.WebGLRenderer): number {
  const [restores, setRestores] = useState(0);
  useEffect(() => {
    const restored = () => setRestores((count) => count + 1);
    gl.domElement.addEventListener('webglcontextrestored', restored);
    return () => gl.domElement.removeEventListener('webglcontextrestored', restored);
  }, [gl]);
  return restores;
}
