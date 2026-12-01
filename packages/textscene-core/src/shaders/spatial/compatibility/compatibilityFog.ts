import { FOG_SUN_SCATTER_MIN, FogMode } from '../../../godot/rendering/environment/depthFog.js';
import type { Specialisation } from '../../template/specialisation.js';
import type { TemplateUniforms } from '../../template/templateUniforms.js';
import { writeBindings, type Binding } from '../../uniforms/bindingTable.js';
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

type FogScene = Pick<SpatialScene, 'fog' | 'directionalLights'>;

const FOG_SPECIALISATIONS: readonly Binding<FogScene>[] = [
  {
    uniform: DEPTH_FOG,
    godot: 'rasterizer_scene_gles3.cpp:2713-2715',
    value: ({ fog }) => fog?.mode === FogMode.DEPTH,
  },
  {
    uniform: SUN_SCATTER,
    godot: 'rasterizer_scene_gles3.cpp:3447-3449',
    value: ({ fog, directionalLights }) =>
      (fog?.sunScatter ?? 0) > FOG_SUN_SCATTER_MIN && directionalLights.length > 0,
  },
];

export function specialiseFog(specialisations: ReadonlyMap<string, Specialisation>, scene: FogScene): void {
  writeBindings(FOG_SPECIALISATIONS, specialisations, scene);
}

/** The defines of the fog's specialisations, which every light pass takes. */
export function fogDefines(specialisations: ReadonlyMap<string, Specialisation>): string {
  const defineOf = (name: string, define: string) =>
    specialisations.get(name)?.value === true ? `#define ${define}\n` : '';
  return defineOf(DEPTH_FOG, 'USE_DEPTH_FOG') + defineOf(SUN_SCATTER, 'USE_SUN_SCATTER');
}
