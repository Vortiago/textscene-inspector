/**
 * Where each GLB node sits under the instancing scene, and the node data its override gives it:
 * the shared reading the scene cull and the typed children attached into the GLB both start from.
 */

import type * as THREE from 'three';
import type { LiveNode } from '../../../resources/liveNode';
import { parseGeometryInstance3D } from '../../../nodes/3d/geometryinstance3d/parser';
import type { GeometryInstance3DProperties } from '../../../nodes/3d/geometryinstance3d/types';
import { visibilityParentOf } from '../../../godot/scene/visibilityParent';
import { visualLayersOf } from '../../visualLayers';
import { importedMeshInstance } from '../../../resources/formats/glb/meshInstances';
import { parentPathOf, pathUnder } from '../../../utils/nodePath';
import type { NodePlace } from '../../visibilityRange/visibilityScene';
import { glbRows, glbObjectName, type GlbObjectEntry } from './glbHierarchy';
import { glbOverridePath, isApplicableGlbOverride, resolveGlbOverrideTarget } from './glbNodeOverrides';

export interface GlbRoot {
  path: string | null;
  rawProperties: Readonly<Record<string, string>>;
  overrides: readonly LiveNode[];
  visibilityParent: string | null;
}

/**
 * One GLB node as the instancing scene's headings leave it: where it sits, its node data and the
 * visibility parent it takes from its parent (`node_3d.cpp:1307-1318`), which it passes on to its
 * children.
 */
export interface GlbNodeLink {
  entry: GlbObjectEntry;
  properties: GeometryInstance3DProperties;
  place: Omit<NodePlace, 'order'>;
  /** The override node that gives the node its data, if any. */
  override: LiveNode | undefined;
}

/**
 * Each GLB node below the root in `entries` order, as the instancing scene leaves it. A node
 * without an override of its own is at its Godot path under the root, and takes its parent's
 * visibility parent.
 */
export function glbNodeLinks(
  entries: readonly GlbObjectEntry[],
  root: GlbRoot,
  uniquePaths: ReadonlyMap<string, string> | undefined
): GlbNodeLink[] {
  const overrides = overridesByTarget(entries, root.overrides);
  const paths = new Map<GlbObjectEntry, string>();
  for (const row of glbRows(entries, root.overrides)) {
    if (row.kind === 'node' || (!paths.has(row.entry) && (row.kind === 'bone' || row.kind === 'part')))
      paths.set(row.entry, row.path);
  }
  const passedOn = new Map<string, string | null>();
  return entries.map((entry) => {
    const override = overrides.get(entry.object);
    const path =
      root.path === null
        ? null
        : pathUnder(root.path, override ? glbOverridePath(override) : paths.get(entry)!);
    const properties = glbGeometryProperties(entry.object, override?.rawProperties ?? {});
    // `has`, not `??`: a parent whose own link resolves to none passes none on.
    const parent = parentPathOf(entry.relPath);
    const inherited =
      parent !== null && passedOn.has(parent) ? (passedOn.get(parent) ?? null) : root.visibilityParent;
    const parentPath =
      path === null
        ? inherited
        : visibilityParentOf(path, properties.visibility_parent, inherited, uniquePaths);
    passedOn.set(entry.relPath, parentPath);
    return { entry, properties, place: { path, parentPath }, override };
  });
}

/** @canonical The node data of a GLB mesh, on the layers that `applyGlbNodeOverrides` leaves it */
export function glbGeometryProperties(
  object: THREE.Object3D,
  rawProperties: Readonly<Record<string, string>>
): GeometryInstance3DProperties {
  const heading = { type: 'node', attributes: { name: glbObjectName(object) } } as const;
  return { ...parseGeometryInstance3D(heading, rawProperties), layers: visualLayersOf(object) };
}

/** Each GLB object an override node applies to, with the first override that names it. */
function overridesByTarget(
  entries: readonly GlbObjectEntry[],
  overrides: readonly LiveNode[]
): Map<THREE.Object3D, LiveNode> {
  const byTarget = new Map<THREE.Object3D, LiveNode>();
  for (const override of overrides) {
    if (!isApplicableGlbOverride(override)) continue;
    const target = resolveGlbOverrideTarget(entries, override);
    if (!target || byTarget.has(target)) continue;
    byTarget.set(target, override);
    const mesh = importedMeshInstance(target);
    if (mesh) byTarget.set(mesh, override);
  }
  return byTarget;
}
