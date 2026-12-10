import * as THREE from 'three';
import type { MeshPart } from '../../../r3f/surfacedMeshDrawer/SurfacedMeshDrawer';

/** Each surface of `part` as a part of its own, as Godot draws each surface with its own instance count. */
export function surfaceParts(part: MeshPart): MeshPart[] {
  if (part.materials.length <= 1) return [part];
  return part.geometry.groups.map((group, index) => ({
    geometry: groupGeometry(part.geometry, group),
    materials: [part.materials[group.materialIndex ?? index]],
    surfaceIndices: [part.surfaceIndices?.[index] ?? index],
  }));
}

/** A copy, not a share: disposing a geometry frees the GL buffers of its attributes. */
function groupGeometry(source: THREE.BufferGeometry, group: THREE.GeometryGroup): THREE.BufferGeometry {
  const geometry = source.clone();
  geometry.clearGroups();
  geometry.addGroup(group.start, group.count, 0);
  return geometry;
}
