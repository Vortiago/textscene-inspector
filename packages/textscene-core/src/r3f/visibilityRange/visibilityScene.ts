/**
 * The visibility-range cull of a scene's geometry instances, run once for each render of the
 * scene, before its render list and its shadow pass. Each render camera keeps its own hysteresis
 * state, as each Godot viewport does (`renderer_scene_cull.h:301`).
 */

import * as THREE from 'three';
import {
  acyclicParents,
  cullVisibility,
  type VisibilityCullInstance,
} from '../../godot/rendering/visibilityCull';
import { NO_VISIBILITY_RANGE, type VisibilityRange } from '../../godot/rendering/visibilityRange';
import { observeSceneCull, observeSceneRenderEnd } from '../sceneRenderCamera';
import { PackedBounds } from '../sceneCull/packedBounds';
import { countCameraBounds, withBoundsScan, withFrameStep } from '../frameProfile/frameProfile';
import { SceneLodViews } from '../meshLod/sceneLodViews';
import type { InstanceLod } from '../meshLod/instanceLod';
import { sceneSplitsHold } from '../../shaders/shadows/directional/fitSceneDirectionalShadows';
import { compareTreeOrder, type TreeOrder } from '../contexts/TreeOrderContext';
import { cameraFrustum } from '../../shaders/pipeline/cameraFrustum';
import { occludeInstances, type OccludedInstance } from '../occlusion/viewOcclusion';
import { cameraCullMask } from '../visualLayers';
import { truncate } from '@textscene/utils/truncate';

/** Where an instance's node sits in the scene tree, and which node it names as visibility parent. */
export interface NodePlace {
  /** Its node path, or null outside the dispatcher, where nothing can name it as a parent. */
  readonly path: string | null;
  /** The node path of its visibility parent, or null for none. */
  readonly parentPath: string | null;
  /** Godot sets the visibility links in tree order, as each node enters the tree (`node_3d.cpp:176`). */
  readonly order: TreeOrder;
}

/** What places an instance in the cull's topology: which instances it measures, and their links. */
export interface VisibilityLinks extends NodePlace {
  readonly hasRange: boolean;
}

/** A GeometryInstance3D as the scene cull sees it. */
export interface VisibilityInstance extends OccludedInstance {
  /** A new object whenever a field changes, so the cull rebuilds its topology only then. */
  readonly links: VisibilityLinks;
  readonly range: VisibilityRange;
  /** `layers`, which the camera's `cull_mask` tests. */
  readonly layers: number;
  /**
   * Whether its pose and its box are known. The cull keeps the last result of an instance it cannot
   * place, and of each of its dependants, and hides one it has never measured. Godot never holds
   * an instance it cannot measure.
   */
  readonly isPlaced: boolean;
  /** Whether the scene cull indexes it (`godot/rendering/visibilityCull.ts`). Read only while it is placed. */
  readonly isIndexed: boolean;
  /** Writes its world AABB, while it is placed. The scene's world matrices are current when the cull calls it. */
  worldBox(target: THREE.Box3): void;
  /** Takes the cull's result for the render about to draw: whether it draws, and its range fade. */
  apply(isVisible: boolean, fade: number): void;
  /** Its mesh LOD pick, which reads the scene's views while it is registered. */
  readonly lod?: InstanceLod;
}

interface InstanceState {
  /** The links the topology was built from. */
  links: VisibilityLinks;
  /** Whether the cull has measured it once, so a later render it cannot measure keeps that result. */
  hasResult: boolean;
  /** Its `viewport_state` bit per render camera. */
  wasVisible: WeakMap<THREE.Camera, boolean>;
}

/** The instances the cull measures, each with its parent's index among them, and the rest. */
interface Topology {
  members: VisibilityInstance[];
  /** With each link that would close a cycle dropped, as the cull drops it. */
  parents: number[];
  /** With no range, parent or dependant: each draws unculled. */
  unculled: VisibilityInstance[];
}

interface SceneInstances {
  instances: Map<VisibilityInstance, InstanceState>;
  bounds: PackedBounds;
  /** Null once an instance joins, leaves or relinks, until the next cull rebuilds it. */
  topology: Topology | null;
  lodViews: SceneLodViews;
  stopObserving: () => void;
}

/** Written only by `registerVisibilityInstance`. A scene leaves it with its last instance. */
// eslint-disable-next-line no-restricted-syntax -- a scene's last instance deletes its entry
const scenes = new WeakMap<THREE.Scene, SceneInstances>();

/** Adds `instance` to the cull of `scene` until the returned function runs. */
export function registerVisibilityInstance(scene: THREE.Scene, instance: VisibilityInstance): () => void {
  const registry = scenes.get(scene) ?? createRegistry(scene);
  const removeBounds = instance.bounds && registry.bounds.add(instance.bounds);
  registry.instances.set(instance, { links: instance.links, hasResult: false, wasVisible: new WeakMap() });
  registry.topology = null;
  if (instance.lod) instance.lod.views = registry.lodViews;
  return () => {
    if (instance.lod) instance.lod.views = null;
    removeBounds?.();
    registry.instances.delete(instance);
    registry.topology = null;
    if (registry.instances.size > 0) return;
    registry.stopObserving();
    scenes.delete(scene);
  };
}

function createRegistry(scene: THREE.Scene): SceneInstances {
  const registry: SceneInstances = {
    instances: new Map(),
    bounds: new PackedBounds(),
    topology: null,
    lodViews: new SceneLodViews(),
    stopObserving: () => {},
  };
  const testView = (camera: THREE.Camera) => cullBounds(registry, camera);
  const applyRanges = (camera: THREE.Camera) => cullScene(scene, registry, camera);
  const stopCulling = observeSceneCull(scene, (camera, target, renderer) => {
    registry.lodViews.open(camera, target);
    withBoundsScan(renderer, testView, camera);
    withFrameStep(renderer, 'Visibility ranges', applyRanges, camera);
    const { updates, tested, inside } = registry.bounds;
    countCameraBounds(renderer, updates, tested, inside);
    occludeInstances(scene, registry.instances, camera, target, renderer);
  });
  const stopClosing = observeSceneRenderEnd(scene, () => registry.lodViews.close());
  registry.stopObserving = () => {
    stopCulling();
    stopClosing();
  };
  scenes.set(scene, registry);
  return registry;
}

/** Scratch, reused by every cull: three renders one scene at a time. */
const frustum = new THREE.Frustum();
const cameraPosition = new THREE.Vector3();
const box = new THREE.Box3();
const boxCentre = new THREE.Vector3();

/** @perFrame */
function cullBounds(registry: SceneInstances, camera: THREE.Camera): void {
  cameraFrustum(camera, frustum);
  registry.bounds.cull(frustum);
}

/** @perFrame */
function cullScene(scene: THREE.Scene, registry: SceneInstances, camera: THREE.Camera): void {
  const { members, parents, unculled } = currentTopology(registry);
  const cullMask = cameraCullMask(camera);
  for (let i = 0; i < unculled.length; i++) unculled[i]!.apply(isOnMask(unculled[i]!, cullMask), 1);
  if (members.length === 0) return;

  cameraPosition.setFromMatrixPosition(camera.matrixWorld);

  const isMeasured = measuredMembers(members, parents);
  const inputs: VisibilityCullInstance[] = [];
  for (let i = 0; i < members.length; i++) {
    inputs.push(
      isMeasured[i]
        ? measuredInput(scene, camera, members[i]!, registry.instances.get(members[i]!)!, parents[i]!)
        : unmeasuredInput(parents[i]!)
    );
    // renderer_scene_cull.cpp:2853
    if (!isOnMask(members[i]!, cullMask)) inputs[i]!.isInView = false;
  }
  const results = cullVisibility(inputs);
  for (let i = 0; i < results.length; i++) {
    const state = registry.instances.get(members[i]!)!;
    if (!isMeasured[i]) {
      if (!state.hasResult) members[i]!.apply(false, 1);
      continue;
    }
    state.hasResult = true;
    state.wasVisible.set(camera, results[i]!.wasVisible);
    members[i]!.apply(results[i]!.isVisible && isOnMask(members[i]!, cullMask), results[i]!.fade);
  }
}

function isOnMask({ layers }: VisibilityInstance, cullMask: number): boolean {
  return (layers & cullMask) !== 0;
}

/** @perFrame */
function measuredInput(
  scene: THREE.Scene,
  camera: THREE.Camera,
  instance: VisibilityInstance,
  state: InstanceState,
  parent: number
): VisibilityCullInstance {
  if (instance.bounds) box.copy(instance.bounds.world);
  else instance.worldBox(box);
  return {
    range: instance.range,
    isIndexed: instance.isIndexed,
    parent,
    distance: cameraPosition.distanceTo(box.getCenter(boxCentre)),
    isInView: (instance.bounds?.isInView ?? frustum.intersectsBox(box)) || sceneSplitsHold(scene, box),
    wasVisible: state.wasVisible.get(camera) ?? false,
  };
}

/** Written only by `measuredMembers`, which every cull runs to completion before the next. */
const placedScratch: boolean[] = [];
const measuredScratch: boolean[] = [];

/**
 * A dependant reads its parent's result. The result is scratch, valid until the next call.
 * @perFrame
 */
function measuredMembers(members: readonly VisibilityInstance[], parents: readonly number[]): boolean[] {
  for (let i = 0; i < members.length; i++) placedScratch[i] = members[i]!.isPlaced;
  for (let i = 0; i < members.length; i++) {
    let isMeasured = true;
    for (let at = i; at >= 0; at = parents[at]!) {
      if (!placedScratch[at]) {
        isMeasured = false;
        break;
      }
    }
    measuredScratch[i] = isMeasured;
  }
  truncate(placedScratch, members.length);
  truncate(measuredScratch, members.length);
  return measuredScratch;
}

/** A stand-in for a member the cull cannot measure: it keeps its links, and its result is dropped. */
function unmeasuredInput(parent: number): VisibilityCullInstance {
  return {
    range: NO_VISIBILITY_RANGE,
    isIndexed: false,
    parent,
    distance: 0,
    isInView: false,
    wasVisible: false,
  };
}

/**
 * The registry's topology, rebuilt when an instance joined, left or relinked since the last cull.
 * @perFrame
 */
function currentTopology(registry: SceneInstances): Topology {
  registry.instances.forEach(relink, registry);
  registry.topology ??= buildTopology(inTreeOrder(registry.instances.keys()));
  return registry.topology;
}

/**
 * Takes the links of `instance` into its `state`, and drops the topology they no longer match.
 * @perFrame
 */
function relink(this: SceneInstances, state: InstanceState, instance: VisibilityInstance): void {
  if (instance.links === state.links) return;
  state.links = instance.links;
  this.topology = null;
}

/**
 * Stable, so instances outside the dispatcher, which tie at the root, keep registration order.
 * @notPerFrame it runs only when the topology rebuilds
 */
function inTreeOrder(instances: Iterable<VisibilityInstance>): VisibilityInstance[] {
  return [...instances].sort((a, b) => compareTreeOrder(a.links.order, b.links.order));
}

/**
 * The instances the cull must measure, those with a range, a parent or a dependant, each with its
 * parent's index, from `instances` in tree order. A parent path that names no registered instance
 * is no parent.
 * @notPerFrame it runs only when the topology rebuilds
 */
function buildTopology(instances: readonly VisibilityInstance[]): Topology {
  const byPath = new Map<string, VisibilityInstance>();
  for (const instance of instances)
    if (instance.links.path !== null) byPath.set(instance.links.path, instance);

  const parentOf = new Map<VisibilityInstance, VisibilityInstance | null>();
  for (const instance of instances) {
    const { parentPath, hasRange } = instance.links;
    const parent = parentPath === null ? undefined : byPath.get(parentPath);
    if (parent) {
      parentOf.set(instance, parent);
      if (!parentOf.has(parent)) parentOf.set(parent, null);
    } else if (hasRange && !parentOf.has(instance)) {
      parentOf.set(instance, null);
    }
  }
  // In tree order, not `parentOf`'s, which takes a parent before its own turn: the cull refuses
  // the later link that closes a cycle.
  const members = instances.filter((instance) => parentOf.has(instance));
  const indexOf = new Map(members.map((instance, i) => [instance, i]));
  return {
    members,
    parents: acyclicParents(
      members.map((instance) => {
        const parent = parentOf.get(instance);
        return parent ? indexOf.get(parent)! : -1;
      })
    ),
    unculled: instances.filter((instance) => !parentOf.has(instance)),
  };
}
