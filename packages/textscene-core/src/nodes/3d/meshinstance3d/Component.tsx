/**
 * Renders a Godot MeshInstance3D through the surfaced mesh drawer: the geometry `useMeshContent`
 * reads, or a magenta wireframe placeholder for a GLB, a mesh type no slice builds, or an
 * unresolvable mesh. A node with no `mesh` draws nothing. A node bound to a Skeleton3D draws its
 * triangles as a THREE.SkinnedMesh.
 */

import * as THREE from 'three';
import { useMemo, useRef, type ReactNode } from 'react';
import type { MeshInstance3DProperties } from './types';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { transformFromNode3DProperties } from '../../../r3f/nodeTransform';
import { useSceneResources, type SceneResources } from '../../../r3f/SceneResourcesContext';
import { useResourceResolution } from '../../../resources/useSubOrExtResource';
import { useMeshContent, type SurfacedMesh, type SurfacedPart } from '../../../r3f/meshes/meshContent';
import { nodeMaterial } from '../../../r3f/materials/materialReference';
import type { ScopedReference } from '../../../resources/reading';
import { SurfacedMeshDrawer, type MeshPart } from '../../../r3f/surfacedMeshDrawer/SurfacedMeshDrawer';
import { isOutgrownBySkin, useSkinSkeleton } from '../../../r3f/meshes/skinSkeleton';
import { useNodePath } from '../../../r3f/contexts/NodePathContext';
import { useMeshSkin } from './useMeshSkin';
import { wireGizmoProgram } from '../../../r3f/components/wireGizmoProgram';
import { FramePoint } from '../../../r3f/components/NodeAabb';
import { useGeometryInstance } from '../../../r3f/visibilityRange/geometryInstance';
import { boxPlacement, partsPlacement, UNPLACED } from '../../../r3f/visibilityRange/placements';
import { SkinnedBounds } from '../../../r3f/sceneCull/skinnedBounds';
import { EMPTY_AABB } from '../../../godot/math/aabb';
import { hasInstanceVertices } from '../../../resources/meshes/godotSurface';

/** What a MeshInstance3D mounts: a mesh draws triangles, a PointMesh draws points. */
type DrawnMesh = THREE.Mesh | THREE.Points;

/** Literal-only, so its key is constant and it never remounts. */
const UNRESOLVED_MESH_MATERIAL = wireGizmoProgram(0xff00ff);

interface MeshInstance3DProps extends NodeComponentProps {
  /**
   * A subclass's editor gizmo. It mounts inside the mesh object, so it takes the node's transform, and
   * only for a mesh that resolved, with the surfaces this node draws: no second decode.
   */
  gizmo?: (mesh: SurfacedMesh) => ReactNode;
}

/**
 * The mesh a node's `mesh` property names, as the surfaces a draw mounts. MeshInstance2D reads it
 * through here too, so the lookup of a mesh moves with this one entry.
 */
export function useMeshInstanceContent(meshRef: string | undefined, pools: SceneResources) {
  return useMeshContent(useResourceResolution(meshRef, pools));
}

export function MeshInstance3D({ node, children, gizmo }: MeshInstance3DProps) {
  const properties = node.properties as MeshInstance3DProperties;
  const pools = useSceneResources();

  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);

  // A `.glb` resolves to nothing and falls through to the placeholder.
  const content = useMeshInstanceContent(properties.mesh, pools);

  // `surface_material_override/N`, keyed by the mesh's own surface numbering. Godot applies them
  // to every kind of mesh alike.
  const surfaceOverrides = useMemo(
    () => resolveSurfaceOverrides(properties.surfaceMaterialOverrides, pools),
    [properties.surfaceMaterialOverrides, pools]
  );

  // The ref lands on the body the drawer mounts, which the instance's placement measures.
  const meshRef = useRef<DrawnMesh | null>(null);

  // The box covers every part, not the body's alone, as Godot's does.
  const drawnParts = content.kind === 'surfaced' ? content.mesh.parts : NO_SURFACED_PARTS;
  const meshBox = content.kind === 'surfaced' ? content.customAabb : null;

  const skin = useMeshSkin(properties, useNodePath());
  const bindCount = skin?.matrices.length ?? 0;
  // Every surface skipped by mesh_get_aabb leaves AABB() before the instance grows the margin.
  const skipsAll = useMemo(
    () =>
      !properties.customAabb &&
      !meshBox &&
      drawnParts.length > 0 &&
      drawnParts.every((part) => isOutgrownBySkin(part.geometry, bindCount)),
    [drawnParts, bindCount, meshBox, properties.customAabb]
  );
  const isUnplaced = skipsAll && !properties.extraCullMargin;
  const skeleton = useSkinSkeleton(isUnplaced ? NO_SURFACED_PARTS : drawnParts, skin);
  const placement = useMemo(() => {
    if (meshBox) return boxPlacement(meshRef, meshBox);
    if (skipsAll) return boxPlacement(meshRef, EMPTY_AABB);
    const geometries = drawnParts.map((part) => part.geometry);
    const posed = skeleton ? new SkinnedBounds(drawnParts, skeleton, bindCount) : undefined;
    return partsPlacement(meshRef, geometries, posed);
  }, [drawnParts, meshBox, skipsAll, skeleton, bindCount]);
  // The placeholder box is not the mesh's, so the cull cannot measure the instance.
  useGeometryInstance(content.kind === 'unresolved' ? UNPLACED : placement);

  const subtree =
    gizmo && content.kind === 'surfaced' ? (
      <>
        {gizmo(content.mesh)}
        {children}
      </>
    ) : (
      children
    );
  const parts = useMemo(() => {
    // Even a surface with no instance vertex buffer contributes its box (mesh_storage.cpp:805,1051).
    const drawn = skeleton ? drawnParts.filter((part) => hasInstanceVertices(part.geometry)) : drawnParts;
    return drawn.map((part) => overriddenPart(part, surfaceOverrides));
  }, [drawnParts, surfaceOverrides, skeleton]);
  // One drawer in every branch: the body keeps the node's descendants mounted while the mesh
  // loads, since they do not depend on the `.tres`.
  return (
    <SurfacedMeshDrawer
      parts={parts}
      body={{ ref: meshRef, name: node.name, transform }}
      skeleton={parts[0]?.geometry.hasAttribute('skinIndex') ? skeleton : null}
      // The skin leaves the instance without bounds.
      isUnplaced={isUnplaced}
    >
      {content.kind === 'unresolved' && UNRESOLVED_MESH}
      {/* A node with no mesh, and a mesh Godot builds no surface for, hold `AABB()`: a point to frame on. */}
      {(content.kind === 'none' || content.kind === 'empty') && <FramePoint />}
      {subtree}
    </SurfacedMeshDrawer>
  );
}

const NO_SURFACED_PARTS: readonly SurfacedPart[] = [];

/**
 * What an unresolved mesh renders as: a failed external `.tres`, or a scene
 * sub-resource whose surfaces could not be read.
 */
const UNRESOLVED_MESH = (
  <>
    <boxGeometry args={[1, 1, 1]} />
    <meshBasicMaterial key={UNRESOLVED_MESH_MATERIAL.key} {...UNRESOLVED_MESH_MATERIAL.props} />
  </>
);

/**
 * `part` with each `surface_material_override/N` over the material of its surface
 * (`render_forward_clustered.cpp:4264`, `mesh_instance_3d.cpp:384`). Godot sizes the override array
 * to the surface count (`mesh_instance_3d.cpp:68,407`), so the draw groups set the slot count and
 * an extra override is dropped: a PrimitiveMesh takes only surface 0's.
 */
function overriddenPart(part: SurfacedPart, overrides: SurfaceOverrides): MeshPart {
  const groupCount = Math.max(part.surfaceIndices.length, 1);
  const materials = Array.from(
    { length: groupCount },
    (_unused, i) => overrides.get(part.surfaceIndices[i] ?? i) ?? part.materials[i]
  );
  return { geometry: part.geometry, materials, surfaceIndices: part.surfaceIndices };
}

/** `surface_material_override/N`, resolved against the scene and keyed by Godot's original surface index. */
type SurfaceOverrides = ReadonlyMap<number, ScopedReference>;

function resolveSurfaceOverrides(
  refs: MeshInstance3DProperties['surfaceMaterialOverrides'],
  scene: SceneResources
): SurfaceOverrides {
  const overrides = new Map<number, ScopedReference>();
  for (const [index, ref] of refs) {
    const source = nodeMaterial(ref, scene);
    if (source) overrides.set(index, source);
  }
  return overrides;
}
