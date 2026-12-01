import { FOG_SUN_SCATTER_MIN, FogMode } from '../../../godot/rendering/environment/depthFog.js';
import type { Specialisation } from '../../template/specialisation.js';
import type { TemplateUniforms } from '../../template/templateUniforms.js';
import type { Binding } from '../../uniforms/bindingTable.js';
import { FOG_BINDINGS } from '../fogBindings.js';
import type { SpatialScene } from '../spatialBindings.js';
import { SCENE_DATA } from '../sceneDataBlock.js';

const DEPTH_FOG = 'use_depth_fog';
const SUN_SCATTER = 'use_sun_scatter';

/** The fog members of GLES3's `SceneData`, which RD's share (rasterizer_scene_gles3.cpp:1606-1623). */
export const COMPATIBILITY_FOG_BINDINGS: readonly Binding<SpatialScene>[] = [
  {
    uniform: `${SCENE_DATA}.fog_enabled`,
    godot: 'rasterizer_scene_gles3.cpp:1606',
    value: ({ fog }) => fog !== undefined,
  },
  ...FOG_BINDINGS,
];

/** Adds the fog's specialisations to `uniforms`, each off until a frame sets it. */
export function declareFogSpecialisations(uniforms: TemplateUniforms): void {
  uniforms.specialisation(DEPTH_FOG, 'bool', false);
  uniforms.specialisation(SUN_SCATTER, 'bool', false);
}

/** Sets the fog's specialisations from the Environment's fog (rasterizer_scene_gles3.cpp:2713, 3447). */
export function specialiseFog(
  specialisations: ReadonlyMap<string, Specialisation>,
  { fog, directionalLights }: Pick<SpatialScene, 'fog' | 'directionalLights'>
): void {
  setSpecialisation(specialisations, DEPTH_FOG, fog?.mode === FogMode.DEPTH);
  const scatters = (fog?.sunScatter ?? 0) > FOG_SUN_SCATTER_MIN && directionalLights.length > 0;
  setSpecialisation(specialisations, SUN_SCATTER, scatters);
}

function setSpecialisation(
  specialisations: ReadonlyMap<string, Specialisation>,
  name: string,
  value: boolean
): void {
  const constant = specialisations.get(name);
  if (constant) constant.value = value;
}

/** The defines of the fog's specialisations, which every light pass takes. */
export function fogDefines(specialisations: ReadonlyMap<string, Specialisation>): string {
  const defineOf = (name: string, define: string) =>
    specialisations.get(name)?.value === true ? `#define ${define}\n` : '';
  return defineOf(DEPTH_FOG, 'USE_DEPTH_FOG') + defineOf(SUN_SCATTER, 'USE_SUN_SCATTER');
}
