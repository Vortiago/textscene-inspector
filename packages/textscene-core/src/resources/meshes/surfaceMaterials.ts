import { descendsFromClass } from '../../godot/classdb/classBaseTypes.js';
import type { ResourceKind, ScopedReference } from '../reading/index.js';
import { iterateSurfaceBlocks, readMaterialRef } from './arraymesh/surfaceFields.js';

/** A shader property read needs the material slots, without decoding vertices or instance transforms. */
export const SURFACE_MATERIALS: ResourceKind<readonly ScopedReference[]> = {
  name: 'MeshSurfaceMaterials',
  accepts: (type) => descendsFromClass(type, 'Mesh') || type === 'MultiMesh',
  decode: ({ type, properties }, follow) => {
    if (type === 'MultiMesh') return follow.read(SURFACE_MATERIALS, properties['mesh']).value ?? [];
    if (descendsFromClass(type, 'PrimitiveMesh')) return [follow.reference(properties['material'])];
    return Array.from(iterateSurfaceBlocks(properties['_surfaces'] ?? ''), (block) =>
      follow.reference(readMaterialRef(block))
    );
  },
};
