import {
  RASTERIZER_SCENE_GLES3_DIRECTIONAL_PASS_FLAGS,
  softShadowFilterFlagOf,
} from '../../../godot/rendering/rasterizerSceneGles3.js';
import { dot, max, normalize, uint, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { MAX_DIRECTIONAL_LIGHTS } from '../../../godot/rendering/lights/directionalShadow.js';
import { DEFAULT_SHADOW_QUALITY_LEVEL } from '../../../godot/rendering/lights/softShadowKernel.js';
import { BlendMode } from '../../../godot/rendering/materials/blendMode.js';
import type { ProgramResources } from '../../template/emitTemplate.js';
import type { Specialisation } from '../../template/specialisation.js';
import type { TemplateUniforms } from '../../template/templateUniforms.js';
import type { Vec3, Vec4 } from '../../tslTypes.js';
import type { DirectionalLight, DirectionalShadow } from '../directionalLights.js';
import type { ColourPasses } from '../spatialTemplate.js';
import { writeBindings, type Binding } from '../../uniforms/bindingTable.js';
import { addedPassFogDefines } from './compatibilityFog.js';
import { GODOT_SHADER_QUALITY, type SpecialisedRender } from '../packedSpecialisation.js';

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

/**
 * The slot of the sun pass `pass` adds: shadowed suns fill the rows from the end (`:3584-3586`).
 * @perFrame
 */
export const sunSlotOf = (pass: number) => MAX_DIRECTIONAL_LIGHTS - 1 - pass;

/** The specialisation that holds pass `pass`'s flags, 0 while the pass draws nothing. */
const passName = (pass: number) => `directional_pass_${pass}`;

/** The specialisation that holds the soft shadow filter flag every sun pass takes. */
const SHADOW_FILTER = 'directional_shadow_filter';

/** Adds each sun pass's specialisation to `uniforms`, each off until a frame sets it, and the filter's. */
export function declareDirectionalPasses(uniforms: TemplateUniforms): void {
  for (let pass = 0; pass < MAX_DIRECTIONAL_LIGHTS; pass++)
    uniforms.specialisation(passName(pass), 'uint', 0);
  uniforms.specialisation(SHADOW_FILTER, 'uint', softShadowFilterFlagOf(DEFAULT_SHADOW_QUALITY_LEVEL));
}

export const DIRECTIONAL_SHADOW_FILTER_SPECIALISATION: Binding<Pick<SpecialisedRender, 'quality'>> = {
  uniform: SHADOW_FILTER,
  godot: 'rasterizer_scene_gles3.cpp:3521-3525',
  /** @perFrame */
  value: ({ quality = GODOT_SHADER_QUALITY }) =>
    softShadowFilterFlagOf(quality.directionalShadows?.level ?? DEFAULT_SHADOW_QUALITY_LEVEL),
};

/** Each pass's flags from the shadowed suns in pass order: a pass of no sun draws nothing. */
const PASS_SPECIALISATIONS: readonly Binding<readonly DirectionalLight[]>[] = Array.from(
  { length: MAX_DIRECTIONAL_LIGHTS },
  (_, pass) => ({
    uniform: passName(pass),
    godot: 'rasterizer_scene_gles3.cpp:3482-3519',
    /** @perFrame */
    value: (shadowedSuns) => {
      const shadow = shadowedSuns[pass]?.shadow;
      return shadow ? flagsOf(shadow) : 0;
    },
  })
);

/** @perFrame */
export function specialiseDirectionalPasses(
  specialisations: ReadonlyMap<string, Specialisation>,
  shadowedSuns: readonly DirectionalLight[]
): void {
  writeBindings(PASS_SPECIALISATIONS, specialisations, shadowedSuns);
}

function flagsOf(shadow: DirectionalShadow): number {
  const splits = splitFlagOf(shadow);
  return (
    RASTERIZER_SCENE_GLES3_DIRECTIONAL_PASS_FLAGS.USE_ADDITIVE_LIGHTING! |
    splits |
    (shadow.blendSplits ? RASTERIZER_SCENE_GLES3_DIRECTIONAL_PASS_FLAGS.LIGHT_USE_PSSM_BLEND! : 0)
  );
}

/** The split mode Godot reads back from the split ends (`rasterizer_scene_gles3.cpp:3506-3512`). */
function splitFlagOf({ splitEnds }: DirectionalShadow): number {
  if (splitEnds[0] === splitEnds[1]) return 0;
  return splitEnds[1] === splitEnds[2]
    ? RASTERIZER_SCENE_GLES3_DIRECTIONAL_PASS_FLAGS.LIGHT_USE_PSSM2!
    : RASTERIZER_SCENE_GLES3_DIRECTIONAL_PASS_FLAGS.LIGHT_USE_PSSM4!;
}

const flagsOfPass = (specialisations: ReadonlyMap<string, Specialisation>, pass: number) =>
  Number(specialisations.get(passName(pass))?.value ?? 0);

/** The defines of a pass that draws: its own flags and the suns' filter. */
function passDefines(specialisations: ReadonlyMap<string, Specialisation>, flags: number): string {
  const filtered = flags | Number(specialisations.get(SHADOW_FILTER)?.value ?? 0);
  const set = Object.keys(RASTERIZER_SCENE_GLES3_DIRECTIONAL_PASS_FLAGS).filter(
    (name) => (filtered & RASTERIZER_SCENE_GLES3_DIRECTIONAL_PASS_FLAGS[name]!) !== 0
  );
  return set.map((name) => `#define ${name}\n`).join('');
}

/** The first pass's defines over the base pass's. An unshaded shader takes no light pass (`:3175`). */
export function firstPassDefines(
  specialisations: ReadonlyMap<string, Specialisation>,
  isUnshaded: boolean
): string {
  const flags = flagsOfPass(specialisations, 0);
  return isUnshaded || flags === 0 ? '' : passDefines(specialisations, flags);
}

/** How the draw takes an added pass's colour so its blend matches Godot's base pass plus the added one. */
export interface AddedPassFold {
  readonly sign: 1 | -1;
  readonly isByAlpha: boolean;
}

/** MUL multiplies the base pass alone, so no fold carries it (rasterizer_scene_gles3.cpp:3257-3297). */
export function addedPassFold(blendMode: number): AddedPassFold | undefined {
  switch (blendMode) {
    case BlendMode.SUB:
      return { sign: -1, isByAlpha: false };
    case BlendMode.PREMULT_ALPHA:
      return { sign: 1, isByAlpha: true };
    case BlendMode.MUL:
      return undefined;
    default:
      return { sign: 1, isByAlpha: false };
  }
}

/** The first pass's sRGB colour with each later pass folded in, so one draw blends as Godot's passes do. */
export function directionalPassColour(passes: ColourPasses): Node {
  const first = passes.stages.fragment() as unknown as Vec4;
  const fold = passes.pipeline.isUnshaded ? undefined : addedPassFold(passes.pipeline.blendMode);
  if (!fold) return first as unknown as Node;
  let rgb = first.rgb;
  for (const added of addedPassColours(passes)) {
    const scaled = fold.isByAlpha ? added.rgb.mul(first.a) : added.rgb;
    rgb = fold.sign > 0 ? rgb.add(scaled) : rgb.sub(scaled);
  }
  return vec4(rgb, first.a) as unknown as Node;
}

/** The sRGB sum of the later passes at their alpha, for a blend no fold carries. None without one. */
export function unfoldedPassColour(passes: ColourPasses): Node | null {
  if (passes.pipeline.isUnshaded || addedPassFold(passes.pipeline.blendMode)) return null;
  const [first, ...rest] = addedPassColours(passes);
  if (!first) return null;
  const rgb = rest.reduce((sum, colour) => sum.add(colour.rgb), first.rgb);
  return vec4(rgb, first.a) as unknown as Node;
}

/** The sRGB colour of each pass after the first under the specialisation values now. */
function addedPassColours({ stages, resources }: ColourPasses): Vec4[] {
  const { specialisations } = resources.uniforms;
  const colours: Vec4[] = [];
  for (let pass = 1; pass < MAX_DIRECTIONAL_LIGHTS; pass++) {
    const flags = flagsOfPass(specialisations, pass);
    if (flags === 0) break;
    const defines =
      ADDED_PASS_DEFINES + addedPassFogDefines(specialisations) + passDefines(specialisations, flags);
    colours.push(stages.fragment(defines, addedPassInputs(pass, resources)) as unknown as Vec4);
  }
  return colours;
}

/**
 * Whether the render keys a pass after the first, which a draw of the later passes draws.
 * @perFrame
 */
export function drawsAddedPasses(specialisations: ReadonlyMap<string, Specialisation>): boolean {
  return flagsOfPass(specialisations, 1) !== 0;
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
