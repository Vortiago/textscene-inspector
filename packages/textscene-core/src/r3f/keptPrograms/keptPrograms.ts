import { useCallback } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** three frees a program when this count reaches zero (r187 `WebGLPrograms.js:679`). */
interface CountedProgram {
  usedTimes: number;
}

/** Written only by `keepOnDispose`; it goes with its renderer, which holds these programs for its life. */
const keptBy = perObject((_renderer: THREE.WebGLRenderer) => new WeakSet<CountedProgram>());

/** One listener per renderer, so a material asked twice is kept once. */
const keeperOf = perObject(
  (renderer: THREE.WebGLRenderer) =>
    function keepOnDispose(event: { target: unknown }) {
      const material = event.target as THREE.Material;
      material.removeEventListener('dispose', keepOnDispose);
      const { programs } = renderer.properties.get(material) as { programs?: Map<string, CountedProgram> };
      const kept = keptBy(renderer);
      programs?.forEach((program) => {
        if (kept.has(program)) return;
        kept.add(program);
        program.usedTimes++;
      });
    }
);

/**
 * Call before the first draw: three adds its own dispose listener then, which frees the programs.
 * @canonical Keep the programs of a material outside React compiled for the renderer's life
 */
export function keepProgramsCompiled(renderer: THREE.WebGLRenderer, material: THREE.Material): void {
  material.addEventListener('dispose', keeperOf(renderer));
}

/**
 * @canonical A material element whose programs stay compiled for the view's life
 */
export function useKeptProgramsRef(): (material: THREE.Material | null) => void {
  const renderer = useThree((state) => state.gl);
  return useCallback(
    (material: THREE.Material | null) => {
      if (material) keepProgramsCompiled(renderer, material);
    },
    [renderer]
  );
}
