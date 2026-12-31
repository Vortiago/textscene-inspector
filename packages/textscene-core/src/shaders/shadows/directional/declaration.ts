import { userDataDeclaration } from '../userDataDeclaration.js';

export interface DirectionalShadowDeclaration {
  /** `directional_shadow_max_distance`. Zero or less leaves the camera's far plane in charge. */
  maxDistance: number;
  /** `directional_shadow_pancake_size`, which moves each box's light side towards the light. */
  pancakeSize: number;
  /** Whether the shadow pass flattens casters nearer the light than the box onto its light side. */
  flattensNearCasters: boolean;
  /** `directional_shadow_fade_start`: the fraction of the slice where the shadow starts to fade. */
  fadeStart: number;
  /** Godot's `shadow_bias` negated, per world unit of a split's depth range. */
  depthBias: number;
  /** The shadow pass's bias per world unit of a split's depth range: zero where the receiver biases. */
  casterBias: number;
  /** `shadow_normal_bias`, in shadow-map texels. The fitter turns it into world units. */
  normalBias: number;
  /** The transmittance bias per world unit of a split's depth range. */
  transmittanceBias: number;
  /** `soft_shadow_scale`: the PCF kernel radius in atlas texels, or the blocker search spread. */
  filterRadius: number;
  /** `softshadow_angle`: the tangent of `light_angular_distance`, which widens each split's box. */
  softShadowAngle: number;
  /** Whether the light turns on Godot's directional soft shadows for the render. */
  drawsSoftShadow: boolean;
  /** How many splits `directional_shadow_mode` draws: 1, 2 or 4. */
  splitCount: number;
  /** `directional_shadow_split_1` to `_3`: where the splits meet, as fractions of the slice. */
  splitOffsets: readonly number[];
  /** `directional_shadow_blend_splits`. */
  blendSplits: boolean;
  /** `shadow_enabled` on and `sky_mode` not Sky Only (`sharesDirectionalShadowAtlas`). */
  sharesAtlas: boolean;
  /** `shadow_caster_mask`, every layer when absent. */
  casterMask?: number;
}

const declaration = userDataDeclaration<DirectionalShadowDeclaration>(
  'directionalShadow',
  (candidate) =>
    typeof candidate.maxDistance === 'number' &&
    typeof candidate.pancakeSize === 'number' &&
    typeof candidate.flattensNearCasters === 'boolean' &&
    typeof candidate.fadeStart === 'number' &&
    typeof candidate.depthBias === 'number' &&
    typeof candidate.casterBias === 'number' &&
    typeof candidate.normalBias === 'number' &&
    typeof candidate.transmittanceBias === 'number' &&
    typeof candidate.filterRadius === 'number' &&
    typeof candidate.softShadowAngle === 'number' &&
    typeof candidate.drawsSoftShadow === 'boolean' &&
    typeof candidate.splitCount === 'number' &&
    Array.isArray(candidate.splitOffsets) &&
    typeof candidate.blendSplits === 'boolean' &&
    typeof candidate.sharesAtlas === 'boolean'
);

/** The `userData` entry that declares a light's shadow, to merge into the light's `userData`. */
export const directionalShadowUserData = declaration.userData;

/** The light's declaration, or null for a light that made none, which the fitter leaves alone. */
export const readDirectionalShadowDeclaration = declaration.read;
