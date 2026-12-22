/**
 * `cast_shadow`, GeometryInstance3D state (`renderer_scene_cull.cpp:732`) and never material
 * state, since a `.tres` material is shared. Its four values (`rendering_server.h:1494-1499`)
 * outgrow three's boolean `castShadow`, so the rest rides the per-surface draw hooks.
 */

import * as THREE from 'three';
import { ShadowCastingSetting } from '../godot/rendering/rendering';
import {
  UNRANGED_INSTANCE,
  surfaceDrawHooks,
  type CastRule,
  type DrawnInstance,
  type SurfaceDrawHooks,
} from './surfaceDrawHooks';
import type { EnumValue } from '../godot/classdb/enumNames.js';
import { castCullOf } from '../shaders/pipeline/shadowCasters.js';

/** What every GeometryInstance3D consumer mounts: `castShadow` and the four draw hooks. */
export interface ShadowCastingEffects extends SurfaceDrawHooks {
  /** `Object3D.castShadow`. */
  castShadow: boolean;
}

/**
 * Godot's shadow pass keeps the material's own cull unless it uses double-sided
 * shadows (`render_forward_clustered.cpp:395-411`). three flips FrontSide↔BackSide
 * for the depth material against acne (r187 `WebGLShadowMap.js:51`, applied at `:490`),
 * and every value undoes that. `shadowSide` is three's own per-material override.
 */
function materialCull(depthMaterial: THREE.Material, material: THREE.Material): void {
  depthMaterial.side = castCullOf(material);
}

/**
 * DOUBLE_SIDED sets `cast_double_sided_shadows`, which drops the shadow pass's
 * cull. Safe on three's shared depth material: `getDepthMaterial` reassigns `side`
 * per object before the hook (r187 `WebGLShadowMap.js:486-490`), so nothing leaks.
 */
function bothFaces(depthMaterial: THREE.Material): void {
  depthMaterial.side = THREE.DoubleSide;
}

/** What each `cast_shadow` value sets: three's `castShadow`, and the rule its draw hooks follow. */
interface CastSetting {
  castShadow: boolean;
  rule: CastRule;
}

const CAST_SETTINGS: Readonly<Record<EnumValue<typeof ShadowCastingSetting>, CastSetting>> = {
  [ShadowCastingSetting.OFF]: {
    castShadow: false,
    rule: { drawsColour: true, shadowSide: materialCull },
  },
  [ShadowCastingSetting.ON]: {
    castShadow: true,
    rule: { drawsColour: true, shadowSide: materialCull },
  },
  [ShadowCastingSetting.DOUBLE_SIDED]: {
    castShadow: true,
    rule: { drawsColour: true, shadowSide: bothFaces },
  },
  [ShadowCastingSetting.SHADOWS_ONLY]: {
    castShadow: true,
    rule: { drawsColour: false, shadowSide: materialCull },
  },
};

/** Absent or unrecognised `cast_shadow` is Godot's default, ON. */
function castSettingOf(value: number | undefined): CastSetting {
  return (
    CAST_SETTINGS[value as EnumValue<typeof ShadowCastingSetting>] ?? CAST_SETTINGS[ShadowCastingSetting.ON]
  );
}

function castEffects({ castShadow, rule }: CastSetting, instance: DrawnInstance): ShadowCastingEffects {
  return Object.freeze({ castShadow, ...surfaceDrawHooks(rule, instance) });
}

// One frozen result per value: an unstable object would churn the mesh props.
const UNRANGED_EFFECTS = new Map(
  Object.values(CAST_SETTINGS).map((setting) => [setting, castEffects(setting, UNRANGED_INSTANCE)])
);

/** The effects of an instance with no visibility range. */
export function shadowCastingEffects(value: number | undefined): ShadowCastingEffects {
  return UNRANGED_EFFECTS.get(castSettingOf(value))!;
}

/** The effects of an instance the scene cull and its drawer place. A new object per call. */
export function rangedShadowCastingEffects(
  value: number | undefined,
  instance: DrawnInstance
): ShadowCastingEffects {
  return castEffects(castSettingOf(value), instance);
}

/**
 * What every object that draws part of a mesh sets: `cast_shadow` and the per-surface draw hooks.
 * three fires them per draw group, the shadow pair after `getDepthMaterial` has set the side
 * (r187 `WebGLShadowMap.js:490,548,562`): the only per-surface reach into a draw of an object whose
 * materials and depth material three shares.
 */
export function drawHookProps(shadow: ShadowCastingEffects) {
  return {
    castShadow: shadow.castShadow,
    receiveShadow: true,
    intersectsFrustum: shadow.intersectsFrustum,
    onBeforeRender: shadow.onBeforeRender,
    onAfterRender: shadow.onAfterRender,
    onBeforeShadow: shadow.onBeforeShadow,
    onAfterShadow: shadow.onAfterShadow,
  };
}

/** The JSX props, applied to an object built outside JSX, such as a GLB's meshes. */
export function applyShadowCasting(object: THREE.Object3D, effects: ShadowCastingEffects): void {
  object.castShadow = effects.castShadow;
  object.intersectsFrustum = effects.intersectsFrustum;
  object.onBeforeRender = effects.onBeforeRender;
  object.onAfterRender = effects.onAfterRender;
  object.onBeforeShadow = effects.onBeforeShadow;
  object.onAfterShadow = effects.onAfterShadow;
}
