import * as THREE from 'three';
import { PARTICLES_2D_UNTEXTURED_QUAD_SIZE } from '../../../godot/scene/gpuParticles2d.js';
import type { ImageSize } from '../../../resources/formats/image/imagePixels';
import { atlasDraw } from '../../../r3f/canvasShader/canvasCommands';
import { DRAWN_TEXTURE, type CanvasMeshTexture } from '../../../r3f/canvasMesh/useCanvasMeshTexture';
import { FULL_UV_WINDOW, regionUvWindow, type UvWindow } from '../../../r3f/uvWindow';

/** The quad's width and height: the texture's size, or 1 by 1 with none. */
export function particleQuadSize(size: ImageSize | undefined): [number, number] {
  const { width, height } = size ?? PARTICLES_2D_UNTEXTURED_QUAD_SIZE;
  return [width, height];
}

/** `cpu_particles_2d.cpp:184-229`, `gpu_particles_2d.cpp:691-722`, V up; white needs no colours. */
export function particleQuad(
  width: number,
  height: number,
  { offset, repeat }: UvWindow = FULL_UV_WINDOW
): THREE.BufferGeometry {
  const x = width / 2;
  const y = height / 2;
  const quad = new THREE.BufferGeometry();
  quad.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-x, -y, 0, x, -y, 0, x, y, 0, -x, y, 0], 3)
  );
  const right = offset.x + repeat.x;
  const top = offset.y + repeat.y;
  quad.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute([offset.x, top, right, top, right, offset.y, offset.x, offset.y], 2)
  );
  quad.setIndex([0, 1, 2, 2, 3, 0]);
  return quad;
}

/**
 * The quad of a shaded draw, which binds an AtlasTexture as its whole atlas.
 *
 * @canonical The quad of a shaded 2D particle
 */
export function shadedParticleQuad(texture: CanvasMeshTexture): THREE.BufferGeometry {
  const { atlasCell } = texture[DRAWN_TEXTURE];
  const [width, height] = particleQuadSize(texture.size);
  if (!atlasCell) return particleQuad(width, height);
  const sheetSize = { x: atlasCell.sheetSize.width, y: atlasCell.sheetSize.height };
  return particleQuad(width, height, regionUvWindow(atlasDraw(atlasCell).source, sheetSize));
}
