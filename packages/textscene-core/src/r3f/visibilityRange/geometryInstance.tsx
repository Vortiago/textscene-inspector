/**
 * Each GeometryInstance3D's link to the scene cull, and what Godot sets on the instance for every
 * geometry type: `material_override`, `material_overlay` (`visual_instance_3d.cpp:211-228`),
 * `layers`, `cast_shadow` and the lightmap a LightmapGI assigns it. The registry mounts every
 * GeometryInstance3D component in `withGeometryInstance`, drawn or not, so an undrawn visibility
 * parent still decides its dependants.
 */

import { NO_INSTANCE_VALUES } from '../../godot/scene/instanceShaderParameters';
import { useThree } from '@react-three/fiber';
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { LIGHTMAP_NODE_ITSELF } from '../../godot/scene/lightmapGi';
import { hasGeometryBase } from '../../godot/scene/geometryBase';
import type { GeometryInstance3DProperties } from '../../nodes/3d/geometryinstance3d/types';
import { useNodePath } from '../contexts/NodePathContext';
import { useTreeOrder } from '../contexts/TreeOrderContext';
import type { NodeComponent, NodeComponentProps } from '../NodeComponentRegistry';
import { useParentType } from '../parentSpaceScope';
import { rangedShadowCastingEffects, type ShadowCastingEffects } from '../shadowCasting';
import { FadedSurfacesContext } from '../materials/swappedMaterials';
import { nodeMaterial } from '../materials/materialReference';
import type { ScopedReference } from '../../resources/reading';
import { useSceneResources, type SceneResources } from '../SceneResourcesContext';
import type { DrawnInstance } from '../surfaceDrawHooks';
import { instanceLightmap, NO_INSTANCE_LIGHTMAP, type InstanceLightmap } from '../lightmap/instanceLightmap';
import { lightmapsOf, type LightmapAssignment } from '../lightmap/sceneLightmaps';
import type { CaptureSubject } from '../lightmap/lightmapCaptures';
import { registerVisibilityInstance } from './visibilityScene';
import { useVisibilityParent } from './VisibilityParentContext';
import { UNPLACED, type InstancePlacement } from './placements';
import { CulledInstance } from './culledInstance';
import { useNodeInstanceValues } from '../instanceUniforms/useNodeInstanceValues';
import type { NodeInstanceValues } from '../../shaders/uniforms/nodeInstanceValues';

/** What the base hands every draw of its instance. */
export interface InstanceDraw {
  /** `cast_shadow`, with the draw hooks that skip its colour and sun-shadow draws while culled. */
  shadow: ShadowCastingEffects;
  /** `material_override`: in place of every surface's material. Undefined for none. */
  override: ScopedReference | undefined;
  /** `material_overlay`: every surface drawn a second time. Undefined for none. */
  overlay: ScopedReference | undefined;
  /** `layers`: the render mask a Decal's and a ReflectionProbe's masks test. */
  layers: number;
  /** The instance as the draw hooks read it: its cull state and the node's own pose. */
  instance: DrawnInstance;
  /** `instance_shader_parameters`: the node's values of its materials' `instance` uniforms. */
  instanceUniforms: NodeInstanceValues;
}

/** The draw, with the instance as the base places it and the lightmap its surfaces read. */
interface GeometryInstanceScope extends InstanceDraw {
  instance: CulledInstance;
  /** One object while the instance keeps its path, so a LightmapGI that changes re-renders no drawer. */
  lightmap: InstanceLightmap;
}

/** Null outside a GeometryInstance3D component, and inside the nodes it renders as its children. */
const GeometryInstanceContext = createContext<GeometryInstanceScope | null>(null);
GeometryInstanceContext.displayName = 'GeometryInstanceContext';

/** The index of the baked mesh an instance draws, or `LIGHTMAP_NODE_ITSELF` for the node's own. */
const BakedMeshIndexContext = createContext(LIGHTMAP_NODE_ITSELF);
BakedMeshIndexContext.displayName = 'BakedMeshIndexContext';

/**
 * Makes the GeometryInstance3D it holds the instance of its node's baked mesh `value`: Godot gives
 * each baked mesh an instance of its own, which a LightmapGI names by index (`grid_map.cpp:97-104`).
 */
export const BakedMeshInstance = BakedMeshIndexContext.Provider;

/**
 * The component the registry mounts for a GeometryInstance3D type: `Drawer`, with the node's
 * instance registered with the scene cull for as long as it mounts. The cull runs before every
 * render, so even the first draw is culled.
 */
export function withGeometryInstance(Drawer: NodeComponent): NodeComponent {
  function GeometryInstanceComponent({ node, children }: NodeComponentProps) {
    const scene = useThree((state) => state.scene);
    const path = useNodePath();
    const parentPath = useVisibilityParent();
    const order = useTreeOrder();
    const parentType = useParentType();
    const properties = node.properties as GeometryInstance3DProperties;
    const instance = useMemo(() => new CulledInstance(), []);

    useLayoutEffect(() => {
      instance.update({ path, parentPath, order }, properties);
      instance.hasBase = hasGeometryBase(node.type, node.rawProperties, parentType);
    });
    useLayoutEffect(() => registerVisibilityInstance(scene, instance), [scene, instance]);
    const pools = useSceneResources();
    const bakedMeshIndex = useContext(BakedMeshIndexContext);
    const scope = useInstanceScope({ instance, properties, path, resources: pools, bakedMeshIndex });
    // The nodes it renders as children take their own scope, or none.
    return (
      <InstanceScope scope={scope}>
        <Drawer node={node}>
          {children == null ? children : <OutsideInstance>{children}</OutsideInstance>}
        </Drawer>
      </InstanceScope>
    );
  }
  GeometryInstanceComponent.displayName = `withGeometryInstance(${Drawer.displayName ?? Drawer.name})`;
  return GeometryInstanceComponent;
}

/** What `useInstanceScope` reads of one GeometryInstance3D. */
interface InstanceScopeSource {
  instance: CulledInstance;
  properties: GeometryInstance3DProperties;
  /** The node's path, which a LightmapGI names it by. Null for one no lightmap fits. */
  path: string | null;
  /** The tables the node's material properties resolve in. */
  resources: SceneResources;
  bakedMeshIndex?: number;
}

/** What a GeometryInstance3D hands each draw of its instance, with its dynamic GI capture. */
export function useInstanceScope({
  instance,
  properties,
  path,
  resources,
  bakedMeshIndex = LIGHTMAP_NODE_ITSELF,
}: InstanceScopeSource): GeometryInstanceScope {
  const scene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);
  useLayoutEffect(
    () => (properties.usesDynamicGi ? lightmapsOf(scene).captures.add(instance, invalidate) : undefined),
    [scene, instance, properties.usesDynamicGi, invalidate]
  );
  const shadow = useMemo(
    () => rangedShadowCastingEffects(properties.castShadow, instance),
    [properties.castShadow, instance]
  );
  const override = useMemo(
    () => nodeMaterial(properties.materialOverride, resources),
    [properties.materialOverride, resources]
  );
  const overlay = useMemo(
    () => nodeMaterial(properties.materialOverlay, resources),
    [properties.materialOverlay, resources]
  );
  const { layers } = properties;
  const lightmap = useMemo(
    () => instanceLightmap(scene, path, bakedMeshIndex),
    [scene, path, bakedMeshIndex]
  );
  const instanceUniforms = useNodeInstanceValues(properties.instanceShaderParameters ?? NO_INSTANCE_VALUES);
  return useMemo(
    () => ({ shadow, override, overlay, layers, instance, lightmap, instanceUniforms }),
    [instance, shadow, override, overlay, layers, lightmap, instanceUniforms]
  );
}

/** Hands `scope` to the draws below, which its instance's fade sets. */
export function InstanceScope({ scope, children }: { scope: GeometryInstanceScope; children: ReactNode }) {
  return (
    <GeometryInstanceContext.Provider value={scope}>
      <FadedSurfacesContext.Provider value={scope.instance}>{children}</FadedSurfacesContext.Provider>
    </GeometryInstanceContext.Provider>
  );
}

/** The nodes a drawer renders as its children, outside its instance's scope and fade. */
function OutsideInstance({ children }: { children: ReactNode }) {
  return (
    <GeometryInstanceContext.Provider value={null}>
      <BakedMeshIndexContext.Provider value={LIGHTMAP_NODE_ITSELF}>
        <FadedSurfacesContext.Provider value={null}>{children}</FadedSurfacesContext.Provider>
      </BakedMeshIndexContext.Provider>
    </GeometryInstanceContext.Provider>
  );
}

const MISSING_SCOPE = 'expected a GeometryInstance3D drawer inside withGeometryInstance, got none';

/** The node's instance uniforms a shader of the enclosing GeometryInstance3D reads, or null under none. */
export function useInstanceUniformsOrNull(): NodeInstanceValues | null {
  return useContext(GeometryInstanceContext)?.instanceUniforms ?? null;
}

/** The enclosing GeometryInstance3D's scope. Its drawer's tree always has one. */
function useGeometryInstanceScope(): GeometryInstanceScope {
  const scope = useContext(GeometryInstanceContext);
  if (!scope) throw new Error(MISSING_SCOPE);
  return scope;
}

/** Supplies the instance's placement and any resource-dependent geometry base to the scene cull. */
export function useGeometryInstance(placement: InstancePlacement, resolvedBase?: boolean): CulledInstance {
  const { instance } = useGeometryInstanceScope();
  useLayoutEffect(() => {
    instance.placement = placement;
    instance.resolvedBase = resolvedBase;
    return () => {
      instance.placement = UNPLACED;
      instance.resolvedBase = undefined;
    };
  }, [instance, placement, resolvedBase]);
  return instance;
}

/** What the enclosing node's base hands each draw of its instance. */
export function useInstanceDraw(): InstanceDraw {
  return useGeometryInstanceScope();
}

/**
 * The lightmap of the enclosing GeometryInstance3D, for the one place that mounts a surface's
 * material. Null under no instance: a LightmapGI lights only a VisualInstance3D
 * (`lightmap_gi.cpp:1552-1553`).
 */
export function useInstanceLightmap(): LightmapAssignment | null {
  const lightmap = useContext(GeometryInstanceContext)?.lightmap ?? NO_INSTANCE_LIGHTMAP;
  return useSyncExternalStore(lightmap.subscribe, lightmap.read);
}

/** The enclosing GeometryInstance3D, whose lightmap capture a surface reads. Null under no instance. */
export function useCaptureSubject(): CaptureSubject | null {
  return useContext(GeometryInstanceContext)?.instance ?? null;
}

/** What a drawer under no GeometryInstance3D owns of its draws: it holds no instance material. */
export type OwnInstanceDraw = Pick<InstanceDraw, 'shadow' | 'layers'>;

/**
 * `useInstanceDraw` for a drawer some callers mount under no GeometryInstance3D: `own` stands
 * where no base does, with no instance material.
 *
 * @canonical The instance draw of a drawer that may sit under no GeometryInstance3D
 */
export function useInstanceDrawOr(
  own: OwnInstanceDraw | undefined
): Omit<InstanceDraw, 'instance' | 'instanceUniforms'> {
  const scope = useContext(GeometryInstanceContext);
  if (own) return { ...own, override: undefined, overlay: undefined };
  if (!scope) throw new Error(MISSING_SCOPE);
  return scope;
}
