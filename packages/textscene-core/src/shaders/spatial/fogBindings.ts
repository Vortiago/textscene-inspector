import { bindTexture, type BindTexture } from '../uniforms/passTextures.js';
import { renderedDepthFogRange } from '../../godot/rendering/environment/depthFog.js';
import type { Binding } from '../uniforms/bindingTable.js';
import { fogLightColor } from '../pipeline/environmentFog.js';
import type { SpatialScene } from './spatialBindings.js';
import type { SkyVolumetricFog } from '../sky/skyBindings.js';
import type { TextureNode } from 'three/webgpu';
import { SCENE_DATA } from './sceneDataBlock.js';

const depthRangeOf = ({ fog, camera }: SpatialScene) =>
  renderedDepthFogRange({ begin: fog?.depthBegin ?? 0, end: fog?.depthEnd ?? 0 }, camera.far);

/** Each fog member of `SceneData`. */
export const FOG_BINDINGS: readonly Binding<SpatialScene>[] = [
  {
    uniform: `${SCENE_DATA}.fog_density`,
    godot: 'render_scene_data_rd.cpp:209',
    value: ({ fog }) => fog?.density ?? 0,
  },
  {
    uniform: `${SCENE_DATA}.fog_height`,
    godot: 'render_scene_data_rd.cpp:210',
    value: ({ fog }) => fog?.height ?? 0,
  },
  {
    uniform: `${SCENE_DATA}.fog_height_density`,
    godot: 'render_scene_data_rd.cpp:211',
    value: ({ fog }) => fog?.heightDensity ?? 0,
  },
  {
    uniform: `${SCENE_DATA}.fog_aerial_perspective`,
    godot: 'render_scene_data_rd.cpp:212',
    value: ({ fog }) => fog?.aerialPerspective ?? 0,
  },
  {
    uniform: `${SCENE_DATA}.fog_depth_curve`,
    godot: 'render_scene_data_rd.cpp:214',
    value: ({ fog }) => fog?.depthCurve ?? 0,
  },
  {
    uniform: `${SCENE_DATA}.fog_depth_end`,
    godot: 'render_scene_data_rd.cpp:215',
    value: (frame) => depthRangeOf(frame).end,
  },
  {
    uniform: `${SCENE_DATA}.fog_depth_begin`,
    godot: 'render_scene_data_rd.cpp:216',
    value: (frame) => depthRangeOf(frame).begin,
  },
  {
    uniform: `${SCENE_DATA}.fog_light_color`,
    godot: 'render_scene_data_rd.cpp:218-223',
    value: ({ fog }) => fogLightColor(fog),
  },
  {
    uniform: `${SCENE_DATA}.fog_sun_scatter`,
    godot: 'render_scene_data_rd.cpp:225',
    value: ({ fog }) => fog?.sunScatter ?? 0,
  },
];

const IMPLEMENTATION_DATA = 'implementation_data_block.data';

/** The volumetric fog members of the implementation data (`render_forward_clustered.cpp:731-744`). */
export const VOLUMETRIC_FOG_BINDINGS: readonly Binding<SpatialScene>[] = [
  {
    uniform: `${IMPLEMENTATION_DATA}.volumetric_fog_inv_length`,
    godot: 'render_forward_clustered.cpp:733-737',
    value: ({ volumetricFog }) => volumetricFog?.inverseLength ?? 1,
  },
  {
    uniform: `${IMPLEMENTATION_DATA}.volumetric_fog_detail_spread`,
    godot: 'render_forward_clustered.cpp:740-744',
    value: ({ volumetricFog }) => volumetricFog?.inverseDetailSpread ?? 1,
  },
];

/**
 * Binds the volume the fog pass integrated, which a program reads only while it draws.
 * @perFrame
 */
export function bindVolumetricFog(
  textures: ReadonlyMap<string, TextureNode>,
  volumetricFog: SkyVolumetricFog | undefined,
  bind: BindTexture = bindTexture
): void {
  const volume = textures.get('volumetric_fog_texture');
  if (volume && volumetricFog) bind(volume, volumetricFog.volume);
}
