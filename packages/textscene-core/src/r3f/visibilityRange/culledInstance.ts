/**
 * One GeometryInstance3D's link to the scene cull: the node data React writes after each commit,
 * and the draw state the cull writes before each render. A drawer component and a GLB mesh, which
 * Godot imports as a MeshInstance3D, each hold one.
 */

import * as THREE from 'three';
import { transformBox, transformStoredBox } from '../../shaders/pipeline/transformBox.js';
import { geometryFade } from '../../godot/rendering/fadeAlpha';
import { hasSurface, type Aabb } from '../../godot/math/aabb';
import { DEFAULT_SORTING } from '../../godot/scene/geometryInstance';
import type { InstanceSorting } from '../../godot/rendering/sortDepth';
import {
  hasVisibilityRange,
  NO_VISIBILITY_RANGE,
  type VisibilityRange,
} from '../../godot/rendering/visibilityRange';
import type { GeometryInstance3DProperties } from '../../nodes/3d/geometryinstance3d/types';
import type { DrawnInstance } from '../surfaceDrawHooks';
import type { FadedSurface, FadedSurfaces } from '../materials/swappedMaterials';
import type { NodePlace, VisibilityInstance, VisibilityLinks } from './visibilityScene';
import { compareTreeOrder } from '../contexts/TreeOrderContext';
import { copyAabb, UNPLACED } from './placements';
import { InstanceLod } from '../meshLod/instanceLod';
import type { SurfaceLod } from '../../resources/meshes/surfaceLods';

/** What the cull and the LOD pick read of the node. */
type CulledProperties = Pick<
  GeometryInstance3DProperties,
  | 'visibilityRange'
  | 'transparency'
  | 'customAabb'
  | 'extraCullMargin'
  | 'lodBias'
  | 'ignoresOcclusionCulling'
  | 'sorting'
>;

/** Scratch for one `isPlaced`, `worldBox` or `isIndexed` call: the cull measures one instance at a time. */
const nodeMatrix = new THREE.Matrix4();
const ownBox = new THREE.Box3();
const ownSize = new THREE.Vector3();
/** Scratch for one `boundPose` call. */
const marginBox = new THREE.Box3();

/**
 * One instance's link to the scene cull. React writes its inputs after each commit. Before each
 * render the cull writes `isVisible`, which the draw hooks read through `DrawnInstance`, and the
 * fade of each surface its drawer adds.
 */
export class CulledInstance implements VisibilityInstance, DrawnInstance, FadedSurfaces {
  isVisible = true;
  isOccluded = false;
  occlusionTimeout = 0;
  ignoresOcclusionCulling = false;
  links: VisibilityLinks = { path: null, parentPath: null, order: [], hasRange: false };
  range: VisibilityRange = NO_VISIBILITY_RANGE;
  /** The geometry base from the node properties and class rules, geometryBase.ts. */
  hasBase = false;
  /** The base a drawing component resolves from a resource. */
  resolvedBase: boolean | undefined;
  transparency = 0;
  customAabb: Aabb | null = null;
  sorting: InstanceSorting = DEFAULT_SORTING;
  private extraCullMargin = 0;
  placement = UNPLACED;
  readonly lod = new InstanceLod(this);
  private readonly surfaces = new Set<FadedSurface>();

  private get hasGeometryBase(): boolean {
    return this.resolvedBase ?? this.hasBase;
  }

  /** Takes the node's data. A change of links hands the cull a new links object. */
  update(place: NodePlace, properties: CulledProperties): void {
    const hasRange = hasVisibilityRange(properties.visibilityRange);
    if (!hasSameLinks(this.links, place, hasRange)) this.links = { ...place, hasRange };
    this.range = properties.visibilityRange;
    this.transparency = properties.transparency;
    this.customAabb = properties.customAabb;
    this.extraCullMargin = properties.extraCullMargin;
    this.lod.bias = properties.lodBias;
    this.ignoresOcclusionCulling = properties.ignoresOcclusionCulling;
    this.sorting = properties.sorting;
  }

  /**
   * Whether its pose and its box are known: `custom_aabb`, or the box its drawer measures. The cull
   * indexes no instance without a base, so its box is never read.
   */
  get isPlaced(): boolean {
    if (!this.hasGeometryBase) return true;
    if (!this.placement.nodeMatrixWorld(nodeMatrix)) return false;
    return this.customAabb !== null || this.placement.ownAabb(ownBox);
  }

  /** A base whose box has a surface (`renderer_scene_cull.cpp:1675-1681`), on a node visible in the tree. */
  get isIndexed(): boolean {
    return this.hasVisibleBase && this.hasIndexableBounds;
  }

  get hasVisibleBase(): boolean {
    return this.hasGeometryBase && this.placement.isVisibleInTree();
  }

  get hasIndexableBounds(): boolean {
    if (this.customAabb) return this.extraCullMargin > 0 || hasSurface(this.customAabb.size);
    return (
      this.placement.ownAabb(ownBox) && (this.extraCullMargin > 0 || hasSurface(ownBox.getSize(ownSize)))
    );
  }

  worldBox(target: THREE.Box3): void {
    // `custom_aabb` replaces the instance's own (`renderer_scene_cull.cpp:1988-1992`).
    if (this.customAabb) copyAabb(target, this.customAabb);
    // An instance without a box is never indexed: an empty box leaves no stale scratch behind.
    else if (!this.placement.ownAabb(target)) target.makeEmpty();
    if (!this.placement.nodeMatrixWorld(nodeMatrix)) {
      target.makeEmpty();
      return;
    }
    // RendererSceneCull::_update_instance_aabb grows the local bounds (renderer_scene_cull.cpp:2046).
    if (this.extraCullMargin) target.expandByScalar(this.extraCullMargin);
    transformStoredBox(target, nodeMatrix);
  }

  /** @perFrame renderer_scene_cull.cpp:1987-2048 */
  boundPose(target: THREE.Box3): void {
    if (this.customAabb) return this.worldBox(target);
    if (!this.extraCullMargin || !this.placement.nodeMatrixWorld(nodeMatrix)) return;
    marginBox.min.setScalar(-this.extraCullMargin);
    marginBox.max.setScalar(this.extraCullMargin);
    target.expandByVector(transformBox(marginBox, nodeMatrix.setPosition(0, 0, 0)).max);
  }

  nodeMatrixWorld(target: THREE.Matrix4): boolean {
    return this.placement.nodeMatrixWorld(target);
  }

  get drawnSurfaces(): readonly THREE.Object3D[] | undefined {
    return this.placement.drawnSurfaces;
  }

  pickColourLod(lods: readonly SurfaceLod[], canvasWidth: number): SurfaceLod | null {
    return this.lod.pickColourLod(lods, canvasWidth);
  }

  pickShadowLod(lods: readonly SurfaceLod[], canvasWidth: number): SurfaceLod | null {
    return this.lod.pickShadowLod(lods, canvasWidth);
  }

  apply(isVisible: boolean, rangeFade: number): void {
    this.isVisible = isVisible;
    const fade = geometryFade(this.transparency, rangeFade);
    for (const surface of this.surfaces) surface.applyFade(fade);
  }

  add(surface: FadedSurface): () => void {
    this.surfaces.add(surface);
    return () => this.surfaces.delete(surface);
  }
}

function hasSameLinks(links: VisibilityLinks, place: NodePlace, hasRange: boolean): boolean {
  return (
    links.path === place.path &&
    links.parentPath === place.parentPath &&
    links.hasRange === hasRange &&
    compareTreeOrder(links.order, place.order) === 0
  );
}
