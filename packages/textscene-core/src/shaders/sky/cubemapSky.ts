import * as THREE from 'three';
import { attribute, clamp } from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { ParsedShader } from '../language/parseShader.js';
import { shaderSource } from '../language/parseShader.js';
import { emitTemplateStage } from '../template/emitTemplate.js';
import { linkedProgram, type ProgramTemplate } from '../template/linkedProgram.js';
import { TreeMemo } from '../template/treeMemo.js';
import { defaultTexture } from '../uniforms/defaultTextures.js';
import { GODOT_SAMPLING } from '../uniforms/samplerState.js';
import type { TranspiledUniform } from '../uniforms/transpiledUniform.js';
import { defaultSamplers, fragCoord, skyMesh, type SkyDraw, type SkyOptions } from './transpileSky.js';

/** `mode_cubemap` at the default specialisations, which `_update_sky_radiance` binds (`sky.glsl:3-13`). */
const CUBEMAP_TEMPLATE: ProgramTemplate = {
  shaderType: 'sky',
  template: 'gles3/sky.glsl',
  defines: '\n#define USE_CUBEMAP_PASS\n#define USE_INVERTED_Y\n#define APPLY_TONEMAPPING\n',
  memo: new TreeMemo(),
};

/** `sky_globals.screen_triangle` (`rasterizer_scene_gles3.cpp:4560-4567`). */
const SCREEN_TRIANGLE = Float32Array.of(-1, -1, 3, -1, -1, 3);

const VERTEX_ATTRIBUTE = 'vertex_attrib';

/** A sky as GLES3 draws it into each face of its radiance cube. */
export interface CubemapSky extends SkyDraw {
  readonly parameters: ReadonlyMap<string, TranspiledUniform>;
  /** The black cube the template's other cubes read, which GLES3 leaves unbound here. */
  readonly unsetCube: THREE.Texture;
}

/** The cubemap pass of a sky shader. GLES3 converts no colour of a material (material_storage.cpp:776). */
export function transpileCubemapSky(
  parsed: ParsedShader,
  file: string,
  { sampling = GODOT_SAMPLING, globals }: Pick<SkyOptions, 'sampling' | 'globals'> = {}
): CubemapSky {
  const { linked, resources, parameters, parameterValues } = linkedProgram(parsed, file, CUBEMAP_TEMPLATE, {
    sampling: defaultSamplers(sampling),
    usesLinearColors: false,
    globals,
  });
  const vertex = emitTemplateStage(
    linked('vertex'),
    new Map([...parameterValues, [VERTEX_ATTRIBUTE, attribute(VERTEX_ATTRIBUTE, 'vec2') as unknown as Node]]),
    { name: 'gl_Position', type: 'vec4' },
    resources
  );
  const fragment = emitTemplateStage(
    linked('fragment'),
    new Map([...parameterValues, ['gl_FragCoord', fragCoord('godot')]]),
    { name: 'frag_color', type: 'vec4' },
    resources
  );
  const shader = { parameters: [...parameters.values()], source: shaderSource(parsed, file) };
  // The raw cube is RGB10_A2, which holds 0 to 1 (rasterizer_scene_gles3.cpp:604).
  const mesh = skyMesh(vertex.result, clamp(fragment.result as never, 0, 1) as unknown as Node, shader);
  mesh.geometry.setAttribute(VERTEX_ATTRIBUTE, new THREE.BufferAttribute(SCREEN_TRIANGLE, 2));
  const unsetCube = defaultTexture('cube', 'black');
  for (const name of ['radiance', 'half_res', 'quarter_res']) {
    const node = resources.textures.get(name);
    if (node) node.value = unsetCube;
  }
  return { mesh, uniforms: resources.uniforms.byName, textures: resources.textures, parameters, unsetCube };
}

/** Frees the triangle, the material and the black cube of `sky`. */
export function disposeCubemapSky(sky: CubemapSky): void {
  sky.mesh.geometry.dispose();
  sky.mesh.material.dispose();
  for (const parameter of sky.parameters.values()) parameter.dispose?.();
  sky.unsetCube.dispose();
}
