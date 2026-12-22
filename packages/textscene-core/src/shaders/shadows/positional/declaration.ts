import { userDataDeclaration } from '../userDataDeclaration.js';

export interface PositionalShadowDeclaration {
  /** `shadow_normal_bias`, in ten texels of the light's slot. */
  normalBias: number;
  /** Light pairing and caster selection use separate masks (renderer_scene_cull.cpp:181, :2415). */
  cullMask?: number;
  casterMask?: number;
  /** The PCF kernel's radius, or minus the penumbra's spread (`softShadowRadius.ts`). */
  softShadowRadius: number;
  /** `shadow_bias`, `shadow_blur` and `shadow_transmittance_bias` of an omni or spot light, for its row. */
  bias?: number;
  blur?: number;
  transmittanceBias?: number;
  /** An omni light whose `omni_shadow_mode` draws its casters straight into both paraboloids. */
  isDualParaboloid?: boolean;
}

const declaration = userDataDeclaration<PositionalShadowDeclaration>(
  'positionalShadow',
  ({ normalBias, softShadowRadius }) => typeof normalBias === 'number' && typeof softShadowRadius === 'number'
);

/** The `userData` entry that declares a light's shadow, to merge into the light's `userData`. */
export const positionalShadowUserData = declaration.userData;

/** The light's declaration, or null for a light that made none, which the fitter leaves alone. */
export const readPositionalShadowDeclaration = declaration.read;
