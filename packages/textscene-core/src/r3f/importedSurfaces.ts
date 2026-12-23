import type * as THREE from 'three';
import { importMaterialPath } from '../resources/formats/glb/glbProcessing.js';
import { meshInstanceSurfaces } from '../resources/formats/glb/meshInstances.js';
import { nodeReference, type ScopedReference } from '../resources/reading/index.js';
import { relativeTo } from '../utils/nodePath.js';
import { flattenGlbObjects, glbRowAt, glbRows } from './internal/glb-scene-root/glbHierarchy.js';
import { headedLinkOf, type LiveLink, type LiveTree } from './liveSceneTree.js';

/** @canonical The material file of each surface of a mesh that the import sets, or null for another node */
export function importedSurfacesOf(tree: LiveTree, link: LiveLink): readonly ScopedReference[] | null {
  const { node, scope } = link.step;
  if (!node.importedAs || node.type !== 'MeshInstance3D' || node.rawProperties.mesh !== undefined)
    return null;
  const root = headedLinkOf(tree, link);
  const glb = root.step.groups[0]?.glb;
  const row = glb && glbRowAt(glbRows(flattenGlbObjects(glb)), relativeTo(root.path, link.path)!);
  if (!row) return null;
  return meshInstanceSurfaces(row.object).map(({ material }) =>
    nodeReference(importMaterialPath(material as THREE.Material), scope)
  );
}
