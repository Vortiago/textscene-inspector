import * as THREE from 'three';
import { markDrawnPrimitive } from '../../meshes/godotSurface';

/** Marks each glTF surface with the primitive Godot imports it as, so the translated stage reads its corners. */
export function markSurfacePrimitives(root: THREE.Object3D): void {
  const strips: THREE.Line[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.Points) markDrawnPrimitive(object.geometry, 'points');
    else if (object instanceof THREE.LineSegments) markDrawnPrimitive(object.geometry, 'lines');
    else if (object instanceof THREE.Line) strips.push(object);
  });
  for (const strip of strips) replaceWith(strip, segmentsOf(strip));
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

function replaceWith(object: THREE.Object3D, replacement: THREE.Object3D): void {
  const parent = object.parent;
  if (!parent) throw new Error(`expected a parent of glTF line strip ${object.name}, found none`);
  for (const child of [...object.children]) replacement.add(child);
  parent.children[parent.children.indexOf(object)] = replacement;
  replacement.parent = parent;
  object.parent = null;
}
