import type * as THREE from 'three';
import { importMaterialPath } from '../resources/formats/glb/glbProcessing.js';
import { meshInstanceSurfaces, type MeshSurface } from '../resources/formats/glb/meshInstances.js';
import { nodeReference, type ScopedReference } from '../resources/reading/index.js';
import { relativeTo } from '../utils/nodePath.js';
import { flattenGlbObjects, glbRowAt, glbRows } from './internal/glb-scene-root/glbHierarchy.js';
import { headedLinkOf, type LiveLink, type LiveTree } from './liveSceneTree.js';

/** @canonical The material file of each surface of an imported mesh, or null for a node without one */
export function importedSurfacesOf(tree: LiveTree, link: LiveLink): readonly ScopedReference[] | null {
  const { node, scope } = link.step;
  if (node.rawProperties.mesh !== undefined) return null;
  const surfaces = surfacesAt(tree, link);
  if (!surfaces) return null;
  return surfaces.map(({ material }) => nodeReference(importMaterialPath(material as THREE.Material), scope));
}

/** The surfaces the import gives the node, which a heading that writes `mesh` does not change. */
export function importedSurfaceCountOf(tree: LiveTree, link: LiveLink): number | null {
  return surfacesAt(tree, link)?.length ?? null;
}

function surfacesAt(tree: LiveTree, link: LiveLink): readonly MeshSurface[] | null {
  const { node } = link.step;
  if (!node.importedAs || node.type !== 'MeshInstance3D') return null;
  const root = headedLinkOf(tree, link);
  const glb = root.step.groups[0]?.glb;
  const row = glb && glbRowAt(glbRows(flattenGlbObjects(glb)), relativeTo(root.path, link.path)!);
  return row ? meshInstanceSurfaces(row.object) : null;
}
