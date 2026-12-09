import type * as THREE from 'three';
import { drawShadowCaster, shadowCasterOf, surfaceCasterOf } from '../pipeline/shadowCasters.js';
import { transpiledCasterOf, type CasterLookup } from './transpiledCaster.js';
import { castsShadowOf } from '../pipeline/castsShadow.js';

/** three passes the object and group to a shadow hook, typed as a scene and a group (r187 `:548`). */
type ShadowHook = NonNullable<THREE.Object3D['onBeforeShadow']>;

/**
 * Draws the depth variant of a transpiled surface in place of three's draw, and tells whether it did.
 * @perFrame
 */
export function drawTranspiledCaster(
  renderer: THREE.WebGLRenderer,
  shadowCamera: THREE.Camera,
  geometry: THREE.BufferGeometry,
  depthMaterial: THREE.Material,
  material: THREE.Material,
  object: THREE.Object3D,
  group: THREE.GeometryGroup,
  casterOf: CasterLookup = shadowCasterOf
): boolean {
  const caster = transpiledCasterOf(renderer, material, depthMaterial, casterOf);
  if (!caster) return false;
  drawShadowCaster(renderer, shadowCamera, geometry, caster, object, group);
  return true;
}

/** Written only by `castGodotShadow`, and put back by `restoreSkippedDraw`, which three calls next. */
let skipped: THREE.BufferGeometry | null = null;
let skippedCount = Infinity;

/** @perFrame */
const castGodotShadow: ShadowHook = (
  renderer,
  object,
  _camera,
  shadowCamera,
  geometry,
  depthMaterial,
  group
) => {
  const drawn = object as unknown as THREE.Mesh;
  const drawnGroup = group as unknown as THREE.GeometryGroup;
  const material = Array.isArray(drawn.material)
    ? drawn.material[drawnGroup?.materialIndex ?? 0]
    : drawn.material;
  if (!material) return;
  // Godot keeps the material's cull (`render_forward_clustered.cpp:395-411`). three flips it (r187 `:51`).
  depthMaterial.side = material.shadowSide ?? material.side;
  // Godot's render list leaves out a surface that casts none (`render_forward_clustered.cpp:4078-4088`).
  if (!castsShadowOf(material)) {
    skipDraw(geometry);
    return;
  }
  // three's depth material draws no atlas, so every transpiled surface draws its own depth variant.
  if (
    drawTranspiledCaster(
      renderer,
      shadowCamera,
      geometry,
      depthMaterial,
      material,
      drawn,
      drawnGroup,
      surfaceCasterOf
    )
  )
    skipDraw(geometry);
};

/** Makes three's own draw of `geometry` draw nothing, until `restoreSkippedDraw`. */
function skipDraw(geometry: THREE.BufferGeometry): void {
  // An empty draw range makes three's own draw draw nothing (r187 `WebGLRenderer.js:1227-1252`).
  skipped = geometry;
  skippedCount = geometry.drawRange.count;
  geometry.drawRange.count = 0;
}

/** @perFrame */
function restoreSkippedDraw(): void {
  if (!skipped) return;
  skipped.drawRange.count = skippedCount;
  skipped = null;
}

/** Makes `object`'s transpiled surfaces cast their shadows with their depth variants, as Godot's do. */
export function castGodotShadows(object: THREE.Object3D): void {
  object.onBeforeShadow = castGodotShadow;
  object.onAfterShadow = restoreSkippedDraw;
}
