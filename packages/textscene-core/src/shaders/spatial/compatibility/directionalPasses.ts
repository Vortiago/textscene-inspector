import { dot, max, normalize, uint, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { MAX_DIRECTIONAL_LIGHTS } from '../../../godot/rendering/lights/directionalShadow.js';
import type { ProgramResources } from '../../template/emitTemplate.js';
import type { Specialisation } from '../../template/specialisation.js';
import type { TemplateUniforms } from '../../template/templateUniforms.js';
import type { Vec3, Vec4 } from '../../tslTypes.js';
import type { DirectionalLight, DirectionalShadow } from '../directionalLights.js';
import type { ColourPasses } from '../spatialTemplate.js';
import { writeBindings, type Binding } from '../../uniforms/bindingTable.js';
import { fogDefines } from './compatibilityFog.js';

/** The flags of a directional light pass (`rasterizer_scene_gles3.cpp:3482-3519`), as one value's bits. */
const PASS_FLAGS: Readonly<Record<string, number>> = {
  USE_ADDITIVE_LIGHTING: 1,
  LIGHT_USE_PSSM2: 2,
  LIGHT_USE_PSSM4: 4,
  LIGHT_USE_PSSM_BLEND: 8,
};

/** `directional_shadow/soft_shadow_filter_quality` defaults to Soft Low (`rendering_server.cpp:3707`). */
const DEFAULT_FILTER_DEFINE = '#define SHADOW_MODE_PCF_5\n';

/** A pass after the first lights one sun and nothing else (`rasterizer_scene_gles3.cpp:3453-3460`). */
const ADDED_PASS_DEFINES = [
  'DISABLE_LIGHT_OMNI',
  'DISABLE_LIGHT_SPOT',
  'DISABLE_LIGHT_DIRECTIONAL',
  'DISABLE_REFLECTION_PROBE',
  'DISABLE_LIGHTMAP',
]
  .map((name) => `#define ${name}\n`)
  .join('');

/** The slot of the sun pass `pass` adds: shadowed suns fill the rows from the end (`:3584-3586`). */
export const sunSlotOf = (pass: number) => MAX_DIRECTIONAL_LIGHTS - 1 - pass;

/** The specialisation that holds pass `pass`'s flags, 0 while the pass draws nothing. */
const passName = (pass: number) => `directional_pass_${pass}`;

/** Adds each sun pass's specialisation to `uniforms`, each off until a frame sets it. */
export function declareDirectionalPasses(uniforms: TemplateUniforms): void {
  for (let pass = 0; pass < MAX_DIRECTIONAL_LIGHTS; pass++)
    uniforms.specialisation(passName(pass), 'uint', 0);
}

/** Each pass's flags from the shadowed suns in pass order: a pass of no sun draws nothing. */
const PASS_SPECIALISATIONS: readonly Binding<readonly DirectionalLight[]>[] = Array.from(
  { length: MAX_DIRECTIONAL_LIGHTS },
  (_, pass) => ({
    uniform: passName(pass),
    godot: 'rasterizer_scene_gles3.cpp:3482-3519',
    value: (shadowedSuns) => {
      const shadow = shadowedSuns[pass]?.shadow;
      return shadow ? flagsOf(shadow) : 0;
    },
  })
);

export function specialiseDirectionalPasses(
  specialisations: ReadonlyMap<string, Specialisation>,
  shadowedSuns: readonly DirectionalLight[]
): void {
  writeBindings(PASS_SPECIALISATIONS, specialisations, shadowedSuns);
}

function flagsOf(shadow: DirectionalShadow): number {
  const splits = splitFlagOf(shadow);
  return (
    PASS_FLAGS.USE_ADDITIVE_LIGHTING! | splits | (shadow.blendSplits ? PASS_FLAGS.LIGHT_USE_PSSM_BLEND! : 0)
  );
}

/** The split mode Godot reads back from the split ends (`rasterizer_scene_gles3.cpp:3506-3512`). */
function splitFlagOf({ splitEnds }: DirectionalShadow): number {
  if (splitEnds[0] === splitEnds[1]) return 0;
  return splitEnds[1] === splitEnds[2] ? PASS_FLAGS.LIGHT_USE_PSSM2! : PASS_FLAGS.LIGHT_USE_PSSM4!;
}

const flagsOfPass = (specialisations: ReadonlyMap<string, Specialisation>, pass: number) =>
  Number(specialisations.get(passName(pass))?.value ?? 0);

function flagDefines(flags: number): string {
  const set = Object.keys(PASS_FLAGS).filter((name) => (flags & PASS_FLAGS[name]!) !== 0);
  return DEFAULT_FILTER_DEFINE + set.map((name) => `#define ${name}\n`).join('');
}

/** The first pass's defines over the base pass's. An unshaded shader takes no light pass (`:3175`). */
export function firstPassDefines(
  specialisations: ReadonlyMap<string, Specialisation>,
  isUnshaded: boolean
): string {
  const flags = flagsOfPass(specialisations, 0);
  return isUnshaded || flags === 0 ? '' : flagDefines(flags);
}

/** Godot adds each later pass to the first's sRGB colour (rasterizer_scene_gles3.cpp:3276): one draw sums. */
export function directionalPassColour({ stages, resources, pipeline }: ColourPasses): Node {
  const first = stages.fragment() as unknown as Vec4;
  const { specialisations } = resources.uniforms;
  if (pipeline.isUnshaded) return first as unknown as Node;
  let rgb = first.rgb;
  for (let pass = 1; pass < MAX_DIRECTIONAL_LIGHTS; pass++) {
    const flags = flagsOfPass(specialisations, pass);
    if (flags === 0) break;
    const defines = ADDED_PASS_DEFINES + fogDefines(specialisations) + flagDefines(flags);
    const added = stages.fragment(defines, addedPassInputs(pass, resources));
    rgb = rgb.add((added as unknown as Vec4).rgb);
  }
  return vec4(rgb, first.a) as unknown as Node;
}

/** The uniform of a later pass's own shadow row, which the vertex stage of the first pass leaves out. */
export const addedPassUniform = (pass: number, member: string) => `directional_pass_${pass}.${member}`;

/** A later pass's sun slot, and its shadow coordinates per fragment, not per vertex (scene.glsl:775). */
function addedPassInputs(pass: number, { uniforms, varyings }: ProgramResources): ReadonlyMap<string, Node> {
  const vertex = varyings.of('vec3', 'vertex_interp', false) as unknown as Vec3;
  const normal = normalize(varyings.of('vec3', 'normal_interp', false) as never) as unknown as Vec3;
  const direction = uniforms.uniformOf(addedPassUniform(pass, 'direction'), 'vec3') as unknown as Vec3;
  const normalBias = uniforms.uniformOf(
    addedPassUniform(pass, 'shadow_normal_bias'),
    'vec4'
  ) as unknown as Vec4;
  const baseNormalBias = normal.mul(max(0, dot(direction, normal.negate())).oneMinus()) as unknown as Vec3;
  const coordinate = (split: number, lane: 'x' | 'y' | 'z' | 'w') => {
    const matrix = uniforms.uniformOf(addedPassUniform(pass, `shadow_matrix${split}`), 'mat4');
    const offset = vertex.add(baseNormalBias.mul(normalBias[lane]));
    return (matrix as unknown as Vec4).mul(vec4(offset, 1)) as unknown as Node;
  };
  return new Map([
    ['directional_shadow_index', uint(sunSlotOf(pass)) as unknown as Node],
    ['shadow_coord', coordinate(1, 'x')],
    ['shadow_coord2', coordinate(2, 'y')],
    ['shadow_coord3', coordinate(3, 'z')],
    ['shadow_coord4', coordinate(4, 'w')],
  ]);
}
