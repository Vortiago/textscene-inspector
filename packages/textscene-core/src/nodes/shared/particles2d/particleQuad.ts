import * as THREE from 'three';
import type { ImageSize } from '../../../resources/formats/image/imagePixels';

/** The quad with no texture (`cpu_particles_2d.cpp:186-192`, `gpu_particles_2d.cpp:612-614`). */
const UNTEXTURED_QUAD: ImageSize = { width: 1, height: 1 };

/** The quad's width and height: the texture's size, or 1 by 1 with none. */
export function particleQuadSize(size: ImageSize | undefined): [number, number] {
  const { width, height } = size ?? UNTEXTURED_QUAD;
  return [width, height];
}

/** `cpu_particles_2d.cpp:184-229`, `gpu_particles_2d.cpp:691-722`, V up; white needs no colours. */
export function particleQuad(width: number, height: number): THREE.BufferGeometry {
  const x = width / 2;
  const y = height / 2;
  const quad = new THREE.BufferGeometry();
  quad.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-x, -y, 0, x, -y, 0, x, y, 0, -x, y, 0], 3)
  );
  quad.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  quad.setIndex([0, 1, 2, 2, 3, 0]);
  return quad;
}
