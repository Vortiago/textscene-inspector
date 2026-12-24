import { createPortal, useThree } from '@react-three/fiber';
import { Fragment, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { transformBox } from '../../../shaders/pipeline/transformBox';
import {
  godotMatrixWorld,
  placedMeshFrame,
  vertexScaleOf,
} from '../../../resources/formats/glb/skinnedMeshSpace';
import { primitiveBox } from '../../../resources/formats/glb/primitiveBounds';
import { scaleBox } from '../../bounds';
import { SkinnedBounds } from '../../sceneCull/skinnedBounds';
import { parseGeometryInstance3D } from '../../../nodes/3d/geometryinstance3d/parser';
import type { GeometryInstance3DProperties } from '../../../nodes/3d/geometryinstance3d/types';
import { parseSurfaceMaterialOverrides } from '../../../nodes/3d/meshinstance3d/parser';
import {
  isMeshInstance,
  meshInstanceSurfaces,
  readsNoLightmap,
  type MeshSurface,
} from '../../../resources/formats/glb/meshInstances';
import { ShadowCastingSetting } from '../../../godot/rendering/rendering';
import { applyShadowCasting, shadowCastingEffects } from '../../shadowCasting';
import { CulledInstance } from '../../visibilityRange/culledInstance';
import { registerVisibilityInstance } from '../../visibilityRange/visibilityScene';
import { UNPLACED, type InstancePlacement } from '../../visibilityRange/placements';
import { InstanceScope, useInstanceScope } from '../../visibilityRange/geometryInstance';
import { fitSurfaceBox } from '../../meshes/surfaceBox';
import { visibleInTree } from '../../visibleInTree';
import type { NodePlace } from '../../visibilityRange/visibilityScene';
import { childOrders, useTreeOrder, type TreeOrder } from '../../contexts/TreeOrderContext';
import { useSceneResources, type SceneResources } from '../../SceneResourcesContext';
import { nodeMaterial } from '../../materials/materialReference';
import type { ScopedReference } from '../../../resources/reading';
import { glbObjectName } from './glbHierarchy';
import type { GlbNodeLink, GlbRoot } from './glbNodeLinks';
import { GlbSurface } from './GlbSurface';

/** A MeshInstance3D of a GLB, with its node data. */
interface GlbMeshInstance {
  object: THREE.Object3D;
  place: NodePlace;
  properties: GeometryInstance3DProperties;
  /** The node data its `surface_material_override/N` come from. */
  rawProperties: Readonly<Record<string, string>>;
  /** The tables its material properties resolve in, or undefined for the instancing scene's own. */
  resources: SceneResources | undefined;
}

/** Each MeshInstance3D of `object`, the root first with the instancing node's data, then in tree order. */
function glbMeshInstances(
  object: THREE.Object3D,
  links: readonly GlbNodeLink[],
  root: GlbRoot,
  rootOrder: TreeOrder
): GlbMeshInstance[] {
  const orders = childOrders(rootOrder, links.length);
  const instances: GlbMeshInstance[] = [];
  if (isMeshInstance(object)) {
    instances.push({
      object,
      place: { path: root.path, parentPath: root.visibilityParent, order: rootOrder },
      properties: parseGeometryInstance3D(
        { type: 'node', attributes: { name: glbObjectName(object) } },
        root.rawProperties
      ),
      rawProperties: root.rawProperties,
      resources: undefined,
    });
  }
  links.forEach(({ entry, properties, place, override }, i) => {
    if (!isMeshInstance(entry.object)) return;
    instances.push({
      object: entry.object,
      place: { ...place, order: orders[i]! },
      properties,
      rawProperties: override?.rawProperties ?? NO_PROPERTIES,
      // A grafted override's ids belong to the outer scene that authored it, and its scope carries both.
      resources: override?.scope,
    });
  });
  return instances;
}

const NO_PROPERTIES: Readonly<Record<string, string>> = Object.freeze({});

interface GlbMeshInstancesProps {
  /** The mounted GLB. */
  object: THREE.Object3D;
  /** The GLB's own objects below `object`, read as `glbNodeLinks` reads them. */
  links: readonly GlbNodeLink[];
  root: GlbRoot;
}

/** One instance a MeshInstance3D while its object mounts, so a scene edit keeps its visibility and fade. */
export function GlbMeshInstances({ object, links, root }: GlbMeshInstancesProps) {
  const rootOrder = useTreeOrder();
  const instances = useMemo(
    () => glbMeshInstances(object, links, root, rootOrder),
    [object, links, root, rootOrder]
  );
  return instances.map((mesh) => <GlbMeshInstanceDraw key={mesh.object.uuid} mesh={mesh} />);
}

function GlbMeshInstanceDraw({ mesh }: { mesh: GlbMeshInstance }) {
  const scene = useThree((state) => state.scene);
  const pools = useSceneResources();
  const resources = mesh.resources ?? pools;
  const { object, place, properties } = mesh;
  const instance = useMemo(() => new CulledInstance(), []);
  const surfaces = useMemo(() => meshInstanceSurfaces(object), [object]);
  useLayoutEffect(() => {
    instance.hasBase = true;
    instance.placement = glbPlacement(object, surfaces);
    return () => {
      instance.placement = UNPLACED;
    };
  }, [instance, object, surfaces]);
  useLayoutEffect(() => registerVisibilityInstance(scene, instance), [scene, instance]);
  useLayoutEffect(() => instance.update(place, properties), [instance, place, properties]);
  const scope = useInstanceScope({
    instance,
    properties,
    path: readsNoLightmap(object) ? null : place.path,
    resources,
  });
  useLayoutEffect(() => {
    for (const surface of surfaces) applyShadowCasting(surface, scope.shadow);
    // What `cloneWithMaterials` gives every surface of the import.
    return () => surfaces.forEach((surface) => applyShadowCasting(surface, IMPORTED_SHADOW));
  }, [surfaces, scope.shadow]);
  const surfaceOverrides = useSurfaceOverrides(mesh.rawProperties, resources, properties.materialOverride);
  return (
    <InstanceScope scope={scope}>
      {surfaces.map((surface, index) => (
        <Fragment key={surface.uuid}>
          {createPortal(
            <GlbSurface surface={surface} index={index} override={surfaceOverrides.get(index)} />,
            surface
          )}
        </Fragment>
      ))}
    </InstanceScope>
  );
}

const IMPORTED_SHADOW = shadowCastingEffects(ShadowCastingSetting.ON);

/** Every `surface_material_override/N`, when no `material_override` (`render_forward_clustered.cpp:4206`). */
function useSurfaceOverrides(
  rawProperties: Readonly<Record<string, string>>,
  resources: SceneResources,
  materialOverride: string | undefined
): ReadonlyMap<number, ScopedReference> {
  return useMemo(() => {
    const overrides = new Map<number, ScopedReference>();
    if (materialOverride !== undefined) return overrides;
    for (const [index, ref] of parseSurfaceMaterialOverrides({ ...rawProperties })) {
      const source = nodeMaterial(ref, resources);
      if (source) overrides.set(index, source);
    }
    return overrides;
  }, [rawProperties, resources, materialOverride]);
}

/** The node's live pose and the union of its rigid and posed surfaces in node space. */
function glbPlacement(object: THREE.Object3D, surfaces: readonly MeshSurface[]): InstancePlacement {
  let skins: SkinnedBounds[] | undefined;
  const box = new THREE.Box3();
  const surfaceBox = new THREE.Box3();
  for (const surface of surfaces) {
    const { geometry } = surface;
    if (surface instanceof THREE.SkinnedMesh) {
      const { skeleton } = surface;
      skins ??= [];
      skins.push(
        new SkinnedBounds(geometry, skeleton, skeleton.bones.length, { mesh: surface, owner: object })
      );
      continue;
    }
    if (!fitSurfaceBox(surfaceBox.copy(primitiveBox(geometry)))) continue;
    // A primitive of a Group sits under it, at the transform GLTFLoader gives it.
    if (surface !== object) transformBox(surfaceBox, surface.matrix);
    scaleBox(surfaceBox, vertexScaleOf(surface));
    box.union(surfaceBox);
  }
  return {
    rigid: skins || placedMeshFrame(object) ? undefined : { node: object, box },
    nodeMatrixWorld(target) {
      godotMatrixWorld(object, target);
      return true;
    },
    ownAabb(target) {
      target.copy(box);
      if (skins) {
        for (let i = 0; i < skins.length; i++) target.union(skins[i]!.current());
      }
      return !target.isEmpty();
    },
    isVisibleInTree: () => visibleInTree(object),
  };
}
