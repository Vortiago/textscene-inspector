import * as THREE from 'three';
import type { MeshPart } from '../../../r3f/surfacedMeshDrawer/SurfacedMeshDrawer';
import { keepSurfaceLods } from '../../../resources/meshes/surfaceLods';

/** Each surface of `part` as a part of its own, as Godot draws each surface with its own instance count. */
export function surfaceParts(part: MeshPart): MeshPart[] {
  if (part.materials.length <= 1) return [part];
  return part.geometry.groups.map((group, index) => {
    const slot = group.materialIndex ?? index;
    return {
      geometry: groupGeometry(part.geometry, group, index),
      materials: [part.materials[slot]],
      surfaceIndices: [part.surfaceIndices?.[slot] ?? slot],
    };
  });
}

/** `source`'s attributes and index, shared, drawn over the group's range: one material ignores groups. */
function groupGeometry(
  source: THREE.BufferGeometry,
  group: THREE.GeometryGroup,
  surface: number
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(source.index);
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  geometry.userData = { ...source.userData };
  // With no group of its own, the LOD pick reads the first table it holds.
  keepSurfaceLods(geometry, surface);
  geometry.setDrawRange(group.start, group.count);
  return geometry;
}
