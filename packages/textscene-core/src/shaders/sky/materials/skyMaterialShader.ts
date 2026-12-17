import { panoramaSkyMaterial } from './panoramaSkyMaterial.js';
import { physicalSkyMaterial } from './physicalSkyMaterial.js';
import { proceduralSkyMaterial } from './proceduralSkyMaterial.js';
import type { SkyMaterialGenerator, SkyMaterialProperties, SkyMaterialShader } from './skyMaterial.js';

export type { SkyMaterialProperties, SkyMaterialShader } from './skyMaterial.js';

const GENERATORS: Readonly<Record<string, SkyMaterialGenerator>> = {
  ProceduralSkyMaterial: proceduralSkyMaterial,
  PanoramaSkyMaterial: panoramaSkyMaterial,
  PhysicalSkyMaterial: physicalSkyMaterial,
};

/** Written only by `skyMaterialShader`: at most ten texts, one per variant of Godot's three materials. */
const generatedCodes = new Set<string>();

/** Godot keeps these shaders for the engine's life (`sky_material.cpp:37`), so their programs stay too. */
export function isSkyMaterialShader(code: string): boolean {
  return generatedCodes.has(code);
}

/**
 * Null for a class that is not one of Godot's three sky materials.
 * @canonical Write the shader text of a ProceduralSkyMaterial, a PanoramaSkyMaterial or a PhysicalSkyMaterial.
 */
export function skyMaterialShader(
  className: string,
  material: SkyMaterialProperties
): SkyMaterialShader | null {
  if (!Object.hasOwn(GENERATORS, className)) return null;
  const shader = GENERATORS[className]!(material);
  generatedCodes.add(shader.code);
  return shader;
}
