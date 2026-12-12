import * as THREE from 'three';
import { shareBoneTables } from './godotNodes';
import { markDrawnPrimitive } from '../../meshes/godotSurface';

/**
 * Marks each glTF surface with the primitive Godot imports, which the translated stage reads corners by.
 * @returns `root`, or the segments that stand for it when the root itself is a line strip.
 */
export function markSurfacePrimitives(root: THREE.Object3D): THREE.Object3D {
  const strips: THREE.Line[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.Points) markDrawnPrimitive(object.geometry, 'points');
    else if (object instanceof THREE.LineSegments) markDrawnPrimitive(object.geometry, 'lines');
    else if (object instanceof THREE.Line) strips.push(object);
  });
  let marked = root;
  for (const strip of strips) {
    const segments = replaceWith(strip, segmentsOf(strip));
    if (strip === root) marked = segments;
  }
  return marked;
}

/** The strip as the line list of its segments: the same lines, with a corner list a `flat` value reads. */
function segmentsOf(strip: THREE.Line): THREE.LineSegments {
  const geometry = strip.geometry.clone();
  const order =
    strip.geometry.index?.array ?? Array.from({ length: vertexCount(strip.geometry) }, (_, i) => i);
  const pairs: number[] = [];
  for (let corner = 1; corner < order.length; corner++) pairs.push(order[corner - 1]!, order[corner]!);
  geometry.setIndex(pairs);
  markDrawnPrimitive(geometry, 'lines');
  const segments = new THREE.LineSegments(geometry, strip.material);
  segments.name = strip.name;
  segments.userData = strip.userData;
  shareBoneTables(strip, segments);
  segments.animations = strip.animations;
  segments.layers.mask = strip.layers.mask;
  segments.visible = strip.visible;
  segments.matrix.copy(strip.matrix);
  segments.matrix.decompose(segments.position, segments.quaternion, segments.scale);
  return segments;
}

function vertexCount(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute('position');
  if (!position)
    throw new Error(`expected a position attribute on glTF line strip ${geometry.name}, found none`);
  return position.count;
}

/** Puts `replacement` where `object` stood, with its children. A root has no parent to place it in. */
function replaceWith<T extends THREE.Object3D>(object: THREE.Object3D, replacement: T): T {
  for (const child of [...object.children]) replacement.add(child);
  const parent = object.parent;
  if (!parent) return replacement;
  parent.children[parent.children.indexOf(object)] = replacement;
  replacement.parent = parent;
  object.parent = null;
  return replacement;
}
