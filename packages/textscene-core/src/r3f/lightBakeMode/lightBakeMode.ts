/**
 * Whether each light is baked Static, in uniform arrays every lit program reads by light slot. A
 * lightmapped surface skips a Static light, which its lightmap already holds
 * (`scene_forward_clustered.glsl:2292`, `:2685`, `:2746`; 4.7.2 `:2853` for an area light).
 */

import type * as THREE from 'three';
import { BakeMode } from '../../godot/scene/light.js';
import { declaredLightOf } from '../../shaders/shadows/directional/splitSun.js';
import { slotValues, writeLightValues, type SlottedLights } from '../lightSlots.js';
import { LightUniformArrays } from '../shaderPatch/lightUniformArrays.js';
import { userDataDeclaration } from '../../shaders/shadows/userDataDeclaration.js';
import { truncate } from '@textscene/utils/truncate';

export const LIGHT_STATICS = 'godotLightStatics';
export const AREA_LIGHT_STATICS = 'godotAreaLightStatics';

/** The bake mode a light carries to the writer. */
interface LightBakeModeDeclaration {
  bakeMode: number;
}

const declaration = userDataDeclaration<LightBakeModeDeclaration>(
  'godotLightBakeMode',
  ({ bakeMode }) => typeof bakeMode === 'number'
);

/** The light's declaration, or null for a light that made none, such as a GLB light. */
export const readLightBakeModeDeclaration = declaration.read;

/** The `userData` entry that declares a light's `light_bake_mode`, to merge into its `userData`. */
export function lightBakeModeUserData(bakeMode: number): Record<string, unknown> {
  return declaration.userData({ bakeMode });
}

/** One flag per light, 1 for Static. Written only by `writeLightBakeModeUniforms`. */
const shadedArrays = new LightUniformArrays({ [LIGHT_STATICS]: 1 });
const areaArrays = new LightUniformArrays({ [AREA_LIGHT_STATICS]: 1 });

/** The flags of the area lights, rewritten by each `writeLightBakeModeUniforms`. */
const areaFlags: number[] = [];

/** Gives the arrays to every built-in lit material. */
export function installLightBakeModeUniforms(): void {
  shadedArrays.install();
  areaArrays.install();
}

/**
 * 1 for a light declared Static. A sun shades for the directional light it hangs under
 * (`directionalShadow/splitSun.ts`), so it takes that light's mode. A light without one, such as a
 * GLB light, is no Godot light a bake saw.
 * @perFrame
 */
function staticFlagOf(light: THREE.Light): number {
  const declared = declaredLightOf(light);
  return declared && declaration.read(declared)?.bakeMode === BakeMode.STATIC ? 1 : 0;
}

/**
 * Writes the flag of each light among `slotted`.
 * @perFrame
 */
export function writeLightBakeModeUniforms(slotted: SlottedLights): void {
  writeLightValues(shadedArrays, LIGHT_STATICS, slotValues(slotted, staticFlagOf));
  for (let index = 0; index < slotted.area.length; index++)
    areaFlags[index] = staticFlagOf(slotted.area[index]!);
  truncate(areaFlags, slotted.area.length);
  writeLightValues(areaArrays, AREA_LIGHT_STATICS, areaFlags);
}
