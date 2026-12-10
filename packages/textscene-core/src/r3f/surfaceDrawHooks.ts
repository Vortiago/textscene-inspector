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

/** The four `Object3D` hooks, one prop each: the material factory guard rejects a spread. */
export interface SurfaceDrawHooks {
  onBeforeRender: THREE.Object3D['onBeforeRender'];
  onAfterRender: THREE.Object3D['onAfterRender'];
  onBeforeShadow: THREE.Object3D['onBeforeShadow'];
  onAfterShadow: THREE.Object3D['onAfterShadow'];
}

/** What one `cast_shadow` value changes in a draw (`shadowCasting.ts` holds the four). */
export interface CastRule {
  /** One colour-pass draw: `drawColour` or `skipColourDraw`. */
  colourDraw: (geometry: THREE.BufferGeometry) => void;
  /** Sets three's shared depth material's side for the surface `material` draws. */
  shadowSide: (depthMaterial: THREE.Material, material: THREE.Material) => void;
}

/** What the draw hooks read of the geometry instance a surface belongs to, at draw time. */
export interface DrawnInstance {
  /**
   * Whether the instance passes its visibility-range cull for the render in progress. The scene
   * cull writes it before each render.
   */
  readonly isVisible: boolean;
  /**
   * Writes the node's world transform as Godot holds it, which a billboard or `fixed_size` on the
   * node never moves. False where the object's own pose is the node's.
   */
  nodeMatrixWorld(target: THREE.Matrix4): boolean;
}

/** An instance with no visibility range, posed by its object alone. */
export const UNRANGED_INSTANCE: DrawnInstance = Object.freeze({
  isVisible: true,
  nodeMatrixWorld: () => false,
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
 * What the open draw changed, for its after-hook to put back. Written only by a
 * before-hook and cleared by the after-hook three calls next: three draws one group at
 * a time, so no two draws are ever open together.
 */
let skipped: THREE.BufferGeometry | null = null;
let skippedCount = Infinity;

/**
 * Make this draw draw nothing: an empty `drawRange` gives the GPU zero elements
 * (r187 `WebGLRenderer.js:1227-1252`). On the geometry, which a clone or an overlay shares,
 * so the after-hook puts the count back before any other draw.
 */
function skip(geometry: THREE.BufferGeometry): void {
  skipped = geometry;
  skippedCount = geometry.drawRange.count;
  geometry.drawRange.count = 0;
}

/** @perFrame */
function closeDraw(): void {
  if (skipped) {
    skipped.drawRange.count = skippedCount;
    skipped = null;
  }
}

/** A drawing colour pass: the translated surface poses itself. */
export const drawColour: CastRule['colourDraw'] = () => {};

/** SHADOWS_ONLY's colour pass: the surface draws nothing, and still casts. */
export const skipColourDraw: CastRule['colourDraw'] = (geometry) => {
  skip(geometry);
};

/**
 * The hooks for one `cast_shadow` rule of one instance. A culled instance draws no colour and
 * casts into no directional shadow (`renderer_scene_cull.cpp:2852,3140`). It still casts into an
 * omni or spot shadow, whose cull reads no range (`:2415`).
 * @notPerFrame an instance builds its hooks once
 */
export function surfaceDrawHooks(rule: CastRule, instance: DrawnInstance): SurfaceDrawHooks {
  return {
    onBeforeRender(_renderer, _scene, _camera, geometry) {
      if (!instance.isVisible) {
        skip(geometry);
        return;
      }
      rule.colourDraw(geometry);
    },
    onAfterRender: closeDraw,
    /** @perFrame */
    onBeforeShadow(renderer, object, _camera, shadowCamera, geometry, depthMaterial, group) {
      const material = drawnMaterial(object, group);
      if (!material) return;
      rule.shadowSide(depthMaterial, material);
      // three gives only a DirectionalLight's shadow an orthographic camera.
      if (!instance.isVisible && (shadowCamera as THREE.OrthographicCamera).isOrthographicCamera) {
        skip(geometry);
        return;
      }
      // Godot's render list leaves such a surface out (`render_forward_clustered.cpp:4078-4088`).
      if (!castsShadowOf(material)) {
        skip(geometry);
        return;
      }
      // three passes the object itself here, typed as the scene.
      const drawn = object as unknown as THREE.Object3D;
      // three passes the geometry group, or null for one material, typed as a `Group`.
      const drawnGroup = group as unknown as THREE.GeometryGroup;
      if (
        drawTranspiledCaster(renderer, shadowCamera, geometry, depthMaterial, material, drawn, drawnGroup)
      ) {
        skip(geometry);
        return;
      }
    },
    onAfterShadow: closeDraw,
  };
}
