/**
 * Godot surface state that three holds per object, applied per draw group: a billboard's
 * cameras, the node's pose a program reads, the layers a probe's mask meets, shadow-pass membership,
 * the shadow's alpha cut and SHADOWS_ONLY. three calls each before-hook and its
 * after-hook around one group's draw, with that group's material (r187 `WebGLRenderer.js:2171-2196`,
 * `WebGLShadowMap.js:548-566`), so one mesh can mix surfaces the way Godot does.
 */

import * as THREE from 'three';
import { castsShadowOf } from '../shaders/pipeline/castsShadow';
import { drawTranspiledCaster } from '../shaders/shadows/godotCasters';
import { setCasterBounds, type CasterBounds } from '../shaders/shadows/casterVolume';
import { drawRange, restoreDrawnRange, skipDraw } from '../shaders/pipeline/drawnRange';
import type { SurfaceLod } from '../resources/meshes/surfaceLods';
import { drawnSurfaceLods } from './meshLod/lodDraw';
import { noteLodSaving, noteSkippedDraw } from './frameProfile/uncountedDraws';
import { repeatedDrawOf, type RepeatedDraw } from '../shaders/pipeline/repeats/repeatedDraw';
import { setRepeatInstance, type RepeatInstance } from '../shaders/pipeline/repeats/repeatSources';
import { DEFAULT_SORTING } from '../godot/scene/geometryInstance';
import type { InstanceSorting } from '../godot/rendering/sortDepth';

/** The four `Object3D` hooks, one prop each: the material factory guard rejects a spread. */
export interface SurfaceDrawHooks {
  onBeforeRender: THREE.Object3D['onBeforeRender'];
  onAfterRender: THREE.Object3D['onAfterRender'];
  onBeforeShadow: THREE.Object3D['onBeforeShadow'];
  onAfterShadow: THREE.Object3D['onAfterShadow'];
}

/** What one `cast_shadow` value changes in a draw (`shadowCasting.ts` holds the four). */
export interface CastRule {
  /** False for SHADOWS_ONLY, which Godot lists in no colour pass (renderer_scene_cull.cpp:2907). */
  drawsColour: boolean;
  /** Sets three's shared depth material's side for the surface `material` draws. */
  shadowSide: (depthMaterial: THREE.Material, material: THREE.Material) => void;
}

/** What the draw hooks read of the geometry instance a surface belongs to, at draw time. */
export interface DrawnInstance extends CasterBounds {
  /**
   * Whether the instance passes its visibility-range cull for the render in progress. The scene
   * cull writes it before each render.
   */
  readonly isVisible: boolean;
  /** Whether an occluder hides it from the render in progress, which skips its colour pass alone. */
  readonly isOccluded: boolean;
  /**
   * Writes the node's world transform as Godot holds it, which a billboard or `fixed_size` on the
   * node never moves. False where the object's own pose is the node's.
   */
  nodeMatrixWorld(target: THREE.Matrix4): boolean;
  /** Turns the world box of a skinned draw's pose into the instance's. Left out, the pose's stands. */
  boundPose?(target: THREE.Box3): void;
  /** The objects that each draw a surface of the instance. Left out where one object draws them all. */
  readonly drawnSurfaces?: readonly THREE.Object3D[];
  /** `sorting_offset` and `sorting_use_aabb_center`. */
  readonly sorting: InstanceSorting;
  /** The LOD of `lods` this render's colour pass draws, or null for the full surface. */
  pickColourLod(lods: readonly SurfaceLod[], canvasWidth: number): SurfaceLod | null;
  /** The LOD of `lods` this render's shadow passes draw, or null for the full surface. */
  pickShadowLod(lods: readonly SurfaceLod[], canvasWidth: number): SurfaceLod | null;
}

/** An instance with no visibility range, posed by its object alone. */
export const UNRANGED_INSTANCE: DrawnInstance = Object.freeze({
  isVisible: true,
  isOccluded: false,
  nodeMatrixWorld: () => false,
  sorting: DEFAULT_SORTING,
  pickColourLod: () => null,
  pickShadowLod: () => null,
});

/**
 * three passes the object as the second `onBeforeShadow` argument
 * (r187 `WebGLShadowMap.js:548,562`) and the geometry group as the last, but types
 * them `Scene` and `Group`. Narrow to what this file reads.
 */
type ShadowHookObject = { material?: THREE.Material | THREE.Material[] };
type ShadowHookGroup = { materialIndex?: number } | null;

/** The material three draws for `group` of `object`, from inside a shadow hook. */
function drawnMaterial(object: unknown, group: unknown): THREE.Material | undefined {
  const material = (object as ShadowHookObject | null)?.material;
  if (!Array.isArray(material)) return material;
  return material[(group as ShadowHookGroup)?.materialIndex ?? 0];
}

/**
 * The hooks for one `cast_shadow` rule of one instance. A culled instance draws no colour and
 * casts into no directional shadow (`renderer_scene_cull.cpp:2852,3140`). It still casts into an
 * omni or spot shadow, whose cull reads no range (`:2415`).
 * @notPerFrame an instance builds its hooks once
 */
export function surfaceDrawHooks(rule: CastRule, instance: DrawnInstance): SurfaceDrawHooks {
  const hooks: SurfaceDrawHooks = {
    /** three calls it on the drawn object (r187 `WebGLRenderer.js:2171`). */
    onBeforeRender(this: THREE.Object3D, renderer, scene, _camera, geometry, _material, group) {
      // three passes the geometry group, or null for one material, typed as a `Group`.
      const drawnGroup = group as unknown as THREE.GeometryGroup | null;
      // The sort settled a run for every member, and a render nested since may have culled the first alone.
      const run = repeatedDrawOf(geometry);
      if (!run && !drawsColour(rule, instance)) {
        noteSkippedDraw(renderer, scene, this, geometry, drawnGroup);
        skipDraw(geometry);
        return;
      }
      const lod = run
        ? sortedLodOf(run, drawnGroup)
        : colourLodOf(instance, geometry, drawnGroup, renderer.domElement?.width ?? 0);
      // The saving reads the full range, so it comes before the LOD swaps it.
      if (lod) {
        noteLodSaving(renderer, scene, this, geometry, drawnGroup, lod);
        drawRange(geometry, drawnGroup, lod);
      }
    },
    onAfterRender: restoreDrawnRange,
    /** @perFrame */
    onBeforeShadow(renderer, object, _camera, shadowCamera, geometry, depthMaterial, group) {
      const material = drawnMaterial(object, group);
      if (!material) return;
      rule.shadowSide(depthMaterial, material);
      // three gives only a DirectionalLight's shadow an orthographic camera.
      if (!instance.isVisible && (shadowCamera as THREE.OrthographicCamera).isOrthographicCamera) {
        skipDraw(geometry);
        return;
      }
      // Godot's render list leaves such a surface out (`render_forward_clustered.cpp:4078-4088`).
      if (!castsShadowOf(material)) {
        skipDraw(geometry);
        return;
      }
      // three passes the geometry group, or null for one material, typed as a `Group`.
      const drawnGroup = group as unknown as THREE.GeometryGroup;
      const lods = drawnSurfaceLods(geometry, drawnGroup);
      const lod = lods ? instance.pickShadowLod(lods, renderer.domElement?.width ?? 0) : null;
      if (lod) drawRange(geometry, drawnGroup, lod);
      // three passes the object itself here, typed as the scene.
      const drawn = object as unknown as THREE.Object3D;
      if (
        drawTranspiledCaster(renderer, shadowCamera, geometry, depthMaterial, material, drawn, drawnGroup)
      ) {
        skipDraw(geometry);
        return;
      }
    },
    onAfterShadow: restoreDrawnRange,
  };
  setCasterBounds(hooks.onBeforeShadow, instance);
  setRepeatInstance(hooks.onBeforeRender, repeatOf(rule, instance));
  return hooks;
}

/** What the repeat rule reads of `instance`: the draws its hooks skip, its box and each LOD pick. */
function repeatOf(rule: CastRule, instance: DrawnInstance): RepeatInstance {
  return {
    /** @perFrame */
    isDrawn: () => drawsColour(rule, instance),
    isShared: instance === UNRANGED_INSTANCE,
    /** @perFrame */
    worldBox(target) {
      if (instance.worldBox) instance.worldBox(target);
      else target.makeEmpty();
    },
    /** @perFrame */
    boundPose: (target) => instance.boundPose?.(target),
    /** @perFrame */
    drawnSurfaces: () => instance.drawnSurfaces,
    /** @perFrame */
    sorting: () => instance.sorting,
    /** @perFrame */
    nodeMatrixWorld: (target) => instance.nodeMatrixWorld(target),
    /** @perFrame */
    lodIndex(geometry, group, width) {
      const lods = drawnSurfaceLods(geometry, group);
      const lod = lods ? instance.pickColourLod(lods, width) : null;
      return lod ? lods!.indexOf(lod) + 1 : 0;
    },
  };
}

function drawsColour(rule: CastRule, instance: DrawnInstance): boolean {
  return rule.drawsColour && instance.isVisible && !instance.isOccluded;
}

/** @perFrame */
function sortedLodOf({ geometry, lodIndex }: RepeatedDraw, group: THREE.GeometryGroup | null) {
  return lodIndex > 0 ? drawnSurfaceLods(geometry, group)![lodIndex - 1]! : null;
}

function colourLodOf(
  instance: DrawnInstance,
  geometry: THREE.BufferGeometry,
  group: THREE.GeometryGroup | null,
  width: number
) {
  const lods = drawnSurfaceLods(geometry, group);
  return lods ? instance.pickColourLod(lods, width) : null;
}
