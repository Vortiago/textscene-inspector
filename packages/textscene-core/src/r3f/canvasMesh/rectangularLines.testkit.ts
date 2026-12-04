import type * as THREE from 'three';
import type { ReactThreeTest } from '@react-three/test-renderer';
import { LINE_SIDE_ATTRIBUTE } from '../../shaders/canvas/rectangularLines';

/** The meshes in `scene` that draw 1 px lines as the rectangles of their segments. */
export function rectangularLineMeshes(
  scene: ReactThreeTest.ReactThreeTestInstance
): ReactThreeTest.ReactThreeTestInstance[] {
  return scene.findAll(
    (node) => node.type === 'Mesh' && (node.instance as THREE.Mesh).geometry.hasAttribute(LINE_SIDE_ATTRIBUTE)
  );
}
