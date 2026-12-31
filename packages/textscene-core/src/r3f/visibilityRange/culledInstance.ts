/**
 * One GeometryInstance3D's link to the scene cull: the node data React writes after each commit,
 * and the draw state the cull writes before each render. A drawer component and a GLB mesh, which
 * Godot imports as a MeshInstance3D, each hold one.
 */

import * as THREE from 'three';
import { InstanceBounds } from '../sceneCull/instanceBounds.js';
import { geometryFade } from '../../godot/rendering/fadeAlpha';
import { hasSurface, type Aabb } from '../../godot/math/aabb';
import { DEFAULT_SORTING } from '../../godot/scene/geometryInstance';
import { GODOT_DEFAULT_VISUAL_LAYERS } from '../../godot/scene/visualLayers';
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
import { UNPLACED } from './placements';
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
  | 'layers'
>;

/** `isPlaced` and `hasIndexableBounds` share scratch space as the cull measures one instance at a time. */
const nodeMatrix = new THREE.Matrix4();
const ownBox = new THREE.Box3();
const ownSize = new THREE.Vector3();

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
  layers = GODOT_DEFAULT_VISUAL_LAYERS;
  /** The geometry base from the node properties and class rules, geometryBase.ts. */
  hasBase = false;
  /** The base a drawing component resolves from a resource. */
  resolvedBase: boolean | undefined;
  transparency = 0;
  customAabb: Aabb | null = null;
  sorting: InstanceSorting = DEFAULT_SORTING;
  extraCullMargin = 0;
  placement = UNPLACED;
  readonly lod = new InstanceLod(this);
  private readonly surfaces = new Set<FadedSurface>();
  private isUnfaded = false;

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
    this.layers = properties.layers;
  }

  /**
   * Whether its pose and its box are known: `custom_aabb`, or the box its drawer measures. The cull
   * indexes no instance without a base, so its box is never read.
   */
  get isPlaced(): boolean {
    if (!this.hasGeometryBase || this.bounds.currentWorldBox) return true;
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
    if (this.bounds.currentWorldBox) return this.bounds.hasSurface === true;
    if (this.customAabb) ownSize.copy(this.customAabb.size);
    else {
      if (!this.placement.ownAabb(ownBox)) return false;
      ownSize.subVectors(ownBox.max, ownBox.min);
    }
    return hasSurface(ownSize.addScalar(2 * this.extraCullMargin));
  }

  readonly bounds = new InstanceBounds(this);

  /** @perFrame */
  worldBox(target: THREE.Box3): void {
    if (!this.bounds.currentWorldBox) this.bounds.measure();
    target.copy(this.bounds.world);
  }

  nodeMatrixWorld(target: THREE.Matrix4): boolean {
    return this.placement.nodeMatrixWorld(target);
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
    if (fade === 1 && this.isUnfaded) return;
    this.isUnfaded = fade === 1;
    for (const surface of this.surfaces) surface.applyFade(fade);
  }

  add(surface: FadedSurface): () => void {
    this.isUnfaded = false;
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
