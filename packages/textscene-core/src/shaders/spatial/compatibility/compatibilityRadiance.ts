import * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import type { Specialisation } from '../../template/specialisation.js';
import type { TemplateUniforms } from '../../template/templateUniforms.js';
import type { Binding } from '../../uniforms/bindingTable.js';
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
  textures.set(RADIANCE_MAP, samplerNodeOf('cube', NO_RADIANCE));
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
  return specialisations.get(USES_RADIANCE_MAP)?.value === true ? '#define USE_RADIANCE_MAP\n' : '';
}

/** @perFrame */
export function bindRadianceMap(textures: ReadonlyMap<string, TextureNode>, { sky }: SpatialScene): void {
  const node = textures.get(RADIANCE_MAP);
  if (node) node.value = sky?.radianceCube ?? NO_RADIANCE;
}

/** Scratch of one draw's sky basis, overwritten by the next. */
const radianceXform = new THREE.Matrix4();

/** `basis` as the template holds a `mat3x4`: a `mat4` padded with zeros (`squareMatrices.ts`). */
function zeroPadded(basis: THREE.Matrix3): THREE.Matrix4 {
  radianceXform.setFromMatrix3(basis).elements[15] = 0;
  return radianceXform;
}

/** The sky members of GLES3's `SceneData` (rasterizer_scene_gles3.cpp:1571-1603). */
export const COMPATIBILITY_SKY_BINDINGS: readonly Binding<SpatialScene>[] = [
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
    value: (scene) => zeroPadded(radianceInverseXform(scene)),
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
