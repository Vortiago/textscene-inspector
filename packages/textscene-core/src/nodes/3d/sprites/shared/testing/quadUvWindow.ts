import type * as THREE from 'three';
import type { UvWindow } from '../../../../../r3f/uvWindow';

const TOP_RIGHT = 1;
const BOTTOM_LEFT = 2;

/** The bottom-left UV is the offset. The distance to the top-right UV is the repeat. */
export function quadUvWindow(geometry: THREE.BufferGeometry): UvWindow {
  const uvs = geometry.getAttribute('uv');
  const offset = { x: uvs.getX(BOTTOM_LEFT), y: uvs.getY(BOTTOM_LEFT) };
  return {
    offset,
    repeat: { x: uvs.getX(TOP_RIGHT) - offset.x, y: uvs.getY(TOP_RIGHT) - offset.y },
  };
}
