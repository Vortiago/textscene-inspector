import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { TextureNode } from 'three/webgpu';
import { bindTexture, type BindTexture } from '../../uniforms/passTextures.js';
import { defineWhile, type Specialisation } from '../../template/specialisation.js';
import type { TemplateUniforms } from '../../template/templateUniforms.js';
import type { Binding, WriterBinding } from '../../uniforms/bindingTable.js';
import { defaultTexture } from '../../uniforms/defaultTextures.js';
import { samplerNodeOf } from '../../uniforms/samplerNodes.js';
import { radianceInverseXform } from '../sceneSky.js';
import type { SpatialScene } from '../spatialBindings.js';
import { SCENE_DATA } from '../sceneDataBlock.js';

const RADIANCE_MAP = 'radiance_map';
const USES_RADIANCE_MAP = 'use_radiance_map';

/** Godot's black cube with no sky (rasterizer_scene_gles3.cpp:3084). */
const NO_RADIANCE = defaultTexture('cube', 'black');

/** Declares the radiance cube and its specialisation, off until a sky sets it. Call it before the emit. */
export function declareRadianceMap(textures: Map<string, TextureNode>, uniforms: TemplateUniforms): void {
  textures.set(RADIANCE_MAP, samplerNodeOf('samplerCube', NO_RADIANCE));
  uniforms.specialisation(USES_RADIANCE_MAP, 'bool', false);
}

export const RADIANCE_SPECIALISATION: Binding<Pick<SpatialScene, 'sky'>> = {
  uniform: USES_RADIANCE_MAP,
  godot: 'rasterizer_scene_gles3.cpp:3087-3090',
  /** @perFrame */
  value: ({ sky }) => sky?.radianceCube !== undefined,
};

/** The base pass's radiance define: Godot reads the cube in the base pass only (`:3452-3453`). */
export function radianceMapDefines(specialisations: ReadonlyMap<string, Specialisation>): string {
  return defineWhile(specialisations, USES_RADIANCE_MAP, 'USE_RADIANCE_MAP');
}

/** @perFrame */
export function bindRadianceMap(
  textures: ReadonlyMap<string, TextureNode>,
  { sky }: SpatialScene,
  bind: BindTexture = bindTexture
): void {
  const node = textures.get(RADIANCE_MAP);
  if (node) bind(node, sky?.radianceCube ?? NO_RADIANCE);
}

const radianceOf = perObject((_writer: object) => new THREE.Matrix4());

/** `basis` as the template holds a `mat3x4`: a `mat4` padded with zeros (`squareMatrices.ts`). */
function zeroPadded(basis: THREE.Matrix3, writer: object): THREE.Matrix4 {
  const radianceXform = radianceOf(writer);
  radianceXform.setFromMatrix3(basis).elements[15] = 0;
  return radianceXform;
}

/** The sky members of GLES3's `SceneData` (rasterizer_scene_gles3.cpp:1571-1603). */
export const COMPATIBILITY_SKY_BINDINGS: readonly WriterBinding<SpatialScene>[] = [
  {
    uniform: `${SCENE_DATA}.ambient_color_sky_mix`,
    godot: 'rasterizer_scene_gles3.cpp:1571',
    /** @perFrame */
    value: ({ sky }) => sky?.ambientContribution ?? 0,
  },
  {
    uniform: `${SCENE_DATA}.radiance_inverse_xform`,
    godot: 'rasterizer_scene_gles3.cpp:1591-1593',
    /** @perFrame */
    value: (scene, writer) => zeroPadded(radianceInverseXform(scene, writer), writer),
  },
  {
    uniform: `${SCENE_DATA}.use_ambient_cubemap`,
    godot: 'rasterizer_scene_gles3.cpp:1594',
    /** @perFrame */
    value: ({ sky }) => sky?.isAmbientSource ?? false,
  },
  {
    uniform: `${SCENE_DATA}.use_reflection_cubemap`,
    godot: 'rasterizer_scene_gles3.cpp:1598-1603',
    /** @perFrame */
    value: ({ sky }) => sky?.isReflected ?? false,
  },
];
