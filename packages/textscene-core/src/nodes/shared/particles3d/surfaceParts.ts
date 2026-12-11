import * as THREE from 'three';
import type { MeshPart } from '../../../r3f/surfacedMeshDrawer/SurfacedMeshDrawer';

/** Each surface of `part` as a part of its own, as Godot draws each surface with its own instance count. */
export function surfaceParts(part: MeshPart): MeshPart[] {
  if (part.materials.length <= 1) return [part];
  return part.geometry.groups.map((group, index) => {
    const slot = group.materialIndex ?? index;
    return {
      geometry: groupGeometry(part.geometry, group),
      materials: [part.materials[slot]],
      surfaceIndices: [part.surfaceIndices?.[slot] ?? slot],
    };
  });
}

/** `source`'s attributes and index, shared, drawn over the group's range: one material ignores groups. */
function groupGeometry(source: THREE.BufferGeometry, group: THREE.GeometryGroup): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(source.index);
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  geometry.userData = { ...source.userData };
  geometry.setDrawRange(group.start, group.count);
  return geometry;
}
