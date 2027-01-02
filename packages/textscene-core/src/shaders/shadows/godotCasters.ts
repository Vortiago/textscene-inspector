import type * as THREE from 'three';
import { castCullOf, drawShadowCaster, shadowCasterOf, surfaceCasterOf } from '../pipeline/shadowCasters.js';
import { transpiledCasterOf, type CasterLookup } from './transpiledCaster.js';
import { castsShadowOf } from '../pipeline/castsShadow.js';
import { restoreDrawnRange, skipDraw } from '../pipeline/drawnRange.js';

/** three passes the object and group to a shadow hook, typed as a scene and a group (r187 `:548`). */
type ShadowHook = NonNullable<THREE.Object3D['onBeforeShadow']>;

/** The shadow pass reads a surface's hook before it groups any of its draws. */
export interface ListedCaster {
  /** A package caller has no shared atlas depth shader. */
  readonly usesOwnDepth: boolean;
  readonly testVolume?: THREE.Object3D['intersectsFrustum'];
  draws(object: THREE.Object3D, camera: THREE.Camera): boolean;
  side(material: THREE.Material): THREE.Side;
  lods?(geometry: THREE.BufferGeometry, group: THREE.GeometryGroup | null): readonly CasterLod[] | undefined;
  pick?(lods: readonly CasterLod[], width: number): CasterLod | null;
}

interface CasterLod {
  readonly edgeLength: number;
  readonly start: number;
  readonly count: number;
}

// eslint-disable-next-line no-restricted-syntax -- The installer registers hooks. Unknown hooks draw as three wrote them.
const casters = new WeakMap<ShadowHook, ListedCaster>();

export function setListedCaster(hook: ShadowHook, caster: ListedCaster): void {
  casters.set(hook, caster);
}

/** @perFrame */
export function listedCasterOf(object: THREE.Object3D): ListedCaster | undefined {
  return object.onAfterShadow === restoreDrawnRange ? casters.get(object.onBeforeShadow) : undefined;
}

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
  depthMaterial.side = castCullOf(material);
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

setListedCaster(castGodotShadow, { usesOwnDepth: true, draws: () => true, side: castCullOf });

/** Makes `object`'s transpiled surfaces cast their shadows with their depth variants, as Godot's do. */
export function castGodotShadows(object: THREE.Object3D): void {
  object.onBeforeShadow = castGodotShadow;
  object.onAfterShadow = restoreDrawnRange;
}
