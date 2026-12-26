import * as THREE from 'three';
import type { EnumValue } from '../../godot/classdb/enumNames.js';
import {
  AlphaAntiAliasing,
  turnsOnAlphaToCoverage,
  type AlphaToCoverageMode,
} from '../../godot/rendering/materials/alphaAntialiasing.js';
import { passMembership, usesBlendAlpha } from '../../godot/rendering/materials/alphaPass.js';
import { drawsInShadowPass, type PassMembership } from '../../godot/rendering/shadowPass.js';
import { BlendMode } from '../../godot/rendering/materials/blendMode.js';
import { CullMode } from '../../godot/rendering/materials/cullMode.js';
import { DepthDrawMode } from '../../godot/rendering/materials/depthDrawMode.js';
import {
  STENCIL_COMPARE_WORDS,
  STENCIL_FLAG_WORDS,
  StencilCompare,
  StencilFlag,
} from '../../godot/rendering/materials/stencil.js';
import { isBackBufferHint, type BackBufferHint, type ShaderNode } from '../language/shaderTree.js';
import { writtenNames } from '../language/assignment.js';
import { someIn, everyExpressionIn, everyStatement, variablesRead } from '../language/treeWalk.js';
import {
  ALPHA_TO_COVERAGE_MODES,
  BLEND_MODES,
  CULL_MODES,
  DEPTH_DRAW_MODES,
} from '../material/renderModes.js';
import {
  alphaToCoverageBlendState,
  godotBlendState,
  type MaterialBlendState,
} from '../pipeline/blendState.js';
import { CULL_SIDES } from '../pipeline/cullSide.js';
import { sizesPoints } from '../template/devicePoints.js';
import type { Renderer } from '../preprocessor/renderingMethod.js';
import { applyGodotStencil, type StencilTest } from '../pipeline/stencilState.js';
import {
  DEPTH_MATERIAL_EXCLUDED_FLAGS,
  SCENE_SHADER_FORWARD_CLUSTERED_MODE_FLAGS,
  SCENE_SHADER_FORWARD_CLUSTERED_WRITE_FLAGS,
} from '../../godot/rendering/forwardClustered.js';

/** `depth_test_disabled` is a material flag beside the DEFAULT and INVERTED depth test. */
type DepthTest = 'enabled' | 'disabled' | 'inverted';

/** A spatial shader's pipeline from its modes and built-ins (`scene_shader_forward_clustered.cpp:98-141`). */
export interface SpatialPipeline {
  readonly blendMode: EnumValue<typeof BlendMode>;
  readonly depthDrawMode: EnumValue<typeof DepthDrawMode>;
  readonly depthTest: DepthTest;
  readonly cullMode: EnumValue<typeof CullMode>;
  /** Either mode replaces the blend with ALPHA_TO_COVERAGE (`scene_shader_forward_clustered.cpp:239`). */
  readonly alphaAntialiasing: EnumValue<typeof AlphaAntiAliasing>;
  /** `uses_alpha`: a function names ALPHA. */
  readonly usesAlpha: boolean;
  /** `uses_alpha_clip`: a function names ALPHA_SCISSOR_THRESHOLD or ALPHA_HASH_SCALE. */
  readonly usesAlphaClip: boolean;
  /** `uses_alpha_antialiasing`: a function names ALPHA_ANTIALIASING_EDGE or ALPHA_TEXTURE_COORDINATE. */
  readonly usesAlphaAntialiasing: boolean;
  /** `render_mode depth_prepass_alpha` (`scene_shader_forward_clustered.cpp:128`). */
  readonly usesDepthPrepassAlpha: boolean;
  /** A function reads a uniform of the screen, depth or normal roughness texture. */
  readonly readsScreen: boolean;
  /** The back buffer hints of the uniforms a function reads: `uses_screen_texture` and its kin. */
  readonly buffersRead: ReadonlySet<BackBufferHint>;
  /** The names of the back buffer uniforms a function reads. */
  readonly bufferUniformsRead: ReadonlySet<string>;
  /** A function names DEPTH, renamed `gl_FragDepth` (`scene_shader_forward_clustered.cpp:770`). */
  readonly writesDepth: boolean;
  /** `uses_sss`: a function names SSS_STRENGTH (`scene_shader_forward_clustered.cpp:130`). */
  readonly usesScattering: boolean;
  /** scene_shader_forward_clustered.cpp:838-839, scene_forward_clustered.glsl:1022-1025 */
  readonly usesTransmittance: boolean;
  readonly shadowsDisabled: boolean;
  /** Each flag that is set of those that keep a surface off the shared depth material. */
  readonly depthFlags: ReadonlySet<DepthFlag>;
  readonly animatedShadow?: boolean;
  /** Null without a reference, as Godot's `stencil_enabled` (`scene_shader_forward_clustered.cpp:208`). */
  readonly stencil: StencilTest | null;
  /** Null for the surface's own primitive. Godot draws points whenever `uses_point_size` holds. */
  readonly pointDraw: PointDraw | null;
  /** `render_mode unshaded` (`material_storage.cpp:3009`). */
  readonly isUnshaded: boolean;
  /** `render_mode wireframe` (`scene_shader_forward_clustered.cpp:119`). */
  readonly usesWireframe: boolean;
}

/** Quads (`scene_shader_forward_clustered.cpp:414`), as three writes `gl_PointSize = 1.0`, or 1 px points. */
export type PointDraw = 'emulated' | 'native';

const DEPTH_TESTS: Readonly<Record<string, DepthTest>> = {
  depth_test_default: 'enabled',
  depth_test_disabled: 'disabled',
  depth_test_inverted: 'inverted',
};

function byWord<T extends number>(words: Readonly<Record<T, string>>): Readonly<Record<string, T>> {
  return Object.fromEntries(Object.entries(words).map(([value, word]) => [word, Number(value) as T]));
}

const BLEND_MODE_OF = byWord(BLEND_MODES);
const DEPTH_DRAW_MODE_OF = byWord(DEPTH_DRAW_MODES);
const CULL_MODE_OF = byWord(CULL_MODES);
const ALPHA_ANTIALIASING_OF = byWord(ALPHA_TO_COVERAGE_MODES);

/** A flag of {@link DEPTH_FLAGS}, by Godot's name. */
export type DepthFlag = (typeof DEPTH_MATERIAL_EXCLUDED_FLAGS)[number];

const STENCIL_FLAGS = byWord(STENCIL_FLAG_WORDS);
const STENCIL_COMPARES = byWord(STENCIL_COMPARE_WORDS);

/** The value of the last mode of `table`'s group, or `fallback`. Godot refuses two modes of one group. */
const pickMode = <T>(modes: readonly string[], table: Readonly<Record<string, T>>, fallback: T): T =>
  modes.reduce((picked, mode) => table[mode] ?? picked, fallback);

/** `stencil_mode_values` (`scene_shader_forward_clustered.cpp:154-166`). */
function stencilTest(tree: ShaderNode): StencilTest | null {
  const reference = tree.stencilReference;
  if (reference === undefined) return null;
  const stencilModes = tree.stencilModes.map((mode) => mode.name);
  return {
    flags: stencilModes.reduce((flags, mode) => flags | (STENCIL_FLAGS[mode] ?? 0), 0),
    compare: pickMode(stencilModes, STENCIL_COMPARES, StencilCompare.ALWAYS),
    reference,
  };
}

/** The pipeline state of `tree`. */
export function spatialPipeline(tree: ShaderNode): SpatialPipeline {
  const modes = tree.renderModes.map((mode) => mode.name);
  const pick = <T>(table: Readonly<Record<string, T>>, fallback: T) => pickMode(modes, table, fallback);
  const names = variablesRead(
    tree,
    (variable) => variable.builtIn !== undefined || variable.isUniform === true
  );
  const reads = (...wanted: string[]) => wanted.some((name) => names.has(name));
  const bufferUniforms = tree.uniforms.filter(
    (uniform) => names.has(uniform.name) && isBackBufferHint(uniform.hint)
  );
  const buffersRead = new Set(bufferUniforms.map(({ hint }) => hint as BackBufferHint));
  const pipeline = {
    blendMode: pick(BLEND_MODE_OF, BlendMode.MIX),
    depthDrawMode: pick(DEPTH_DRAW_MODE_OF, DepthDrawMode.OPAQUE_ONLY),
    depthTest: pick(DEPTH_TESTS, 'enabled'),
    cullMode: pick(CULL_MODE_OF, CullMode.BACK),
    alphaAntialiasing: pick(ALPHA_ANTIALIASING_OF, AlphaAntiAliasing.ALPHA_ANTIALIASING_OFF),
    usesDepthPrepassAlpha: modes.includes('depth_prepass_alpha'),
    usesAlpha: reads('ALPHA'),
    usesAlphaClip: reads('ALPHA_SCISSOR_THRESHOLD', 'ALPHA_HASH_SCALE'),
    usesAlphaAntialiasing: reads('ALPHA_ANTIALIASING_EDGE', 'ALPHA_TEXTURE_COORDINATE'),
    writesDepth: reads('DEPTH'),
    usesScattering: reads('SSS_STRENGTH'),
    usesTransmittance: reads('SSS_STRENGTH') && reads('SSS_TRANSMITTANCE_DEPTH'),
    shadowsDisabled: modes.includes('shadows_disabled'),
    readsScreen: buffersRead.size > 0,
    buffersRead,
    bufferUniformsRead: new Set(bufferUniforms.map(({ name }) => name)),
  };
  const usesPointSize = reads('POINT_SIZE', 'POINT_COORD');
  const stencil = stencilTest(tree);
  const flags = depthFlags(tree, modes, { ...pipeline, usesPointSize, usesStencil: stencil !== null });
  const animatedShadow = reads('TIME') && animatesShadow(tree, flags);
  return {
    ...pipeline,
    depthFlags: flags,
    ...(animatedShadow && { animatedShadow }),
    stencil,
    pointDraw: sizesPoints(names) ? 'emulated' : usesPointSize ? 'native' : null,
    usesWireframe: modes.includes('wireframe'),
    isUnshaded: modes.includes('unshaded'),
  };
}

type FlagSources = Pick<SpatialPipeline, 'cullMode' | 'usesAlphaClip' | 'usesAlphaAntialiasing'> & {
  readonly usesPointSize: boolean;
  readonly usesStencil: boolean;
};

function depthFlags(
  tree: ShaderNode,
  modes: readonly string[],
  sources: FlagSources
): ReadonlySet<DepthFlag> {
  const written = new Set(tree.functions.flatMap((definition) => [...writtenNames(definition.body)]));
  const isSet: Readonly<Partial<Record<DepthFlag, boolean>>> = {
    uses_discard: usesDiscard(tree),
    uses_alpha_clip: sources.usesAlphaClip,
    uses_alpha_antialiasing: sources.usesAlphaAntialiasing,
    cull_not_back: sources.cullMode !== CullMode.BACK,
    uses_point_size: sources.usesPointSize,
    stencil_enabled: sources.usesStencil,
  };
  return new Set<DepthFlag>([
    ...modes.flatMap((mode) => SCENE_SHADER_FORWARD_CLUSTERED_MODE_FLAGS[mode] ?? []),
    ...[...written].flatMap((name) => SCENE_SHADER_FORWARD_CLUSTERED_WRITE_FLAGS[name] ?? []),
    ...DEPTH_MATERIAL_EXCLUDED_FLAGS.filter((flag) => isSet[flag]),
  ]);
}

/** shader_compiler.cpp:770-772, :969-976, scene_shader_forward_clustered.cpp:94-96, :246-247 */
function animatesShadow(tree: ShaderNode, flags: ReadonlySet<DepthFlag>): boolean {
  // Godot records TIME only in the entry point itself, including its call arguments.
  for (const { name, body } of tree.functions) {
    const vertex = name === 'vertex' && flags.has('uses_vertex');
    const fragment = (name === 'fragment' || name === 'light') && flags.has('uses_discard');
    if (
      (vertex || fragment) &&
      someIn(
        everyExpressionIn(body),
        (expr) => expr.kind === 'variable' && expr.name === 'TIME' && expr.builtIn !== undefined
      )
    )
      return true;
  }
  return false;
}

function usesDiscard(tree: ShaderNode): boolean {
  return tree.functions.some((definition) =>
    someIn(
      everyStatement(definition.body),
      (statement) => statement.kind === 'control flow' && statement.flow === 'FLOW_OP_DISCARD'
    )
  );
}

/** `uses_alpha_pass` and `uses_depth_in_alpha_pass` (`scene_shader_forward_clustered.h:279-293`). */
export function spatialPassMembership(pipeline: SpatialPipeline): PassMembership {
  return passMembership({
    ...pipeline,
    hasReadScreenAlpha: pipeline.readsScreen,
    usesBlendAlpha: usesBlendAlpha(pipeline.blendMode, pipeline.alphaAntialiasing),
    isDepthTestEnabled: pipeline.depthTest === 'enabled',
  });
}

const usesAlphaPass = (pipeline: SpatialPipeline): boolean => spatialPassMembership(pipeline).alphaPass;

export const castsShadow = (pipeline: SpatialPipeline): boolean =>
  drawsInShadowPass(spatialPassMembership(pipeline));

/** Alpha to coverage: on in the transparent colour pass only (`scene_shader_forward_clustered.cpp:431`). */
export const drawsAlphaToCoverage = (
  pipeline: SpatialPipeline
): pipeline is SpatialPipeline & { readonly alphaAntialiasing: AlphaToCoverageMode } =>
  usesAlphaPass(pipeline) && turnsOnAlphaToCoverage(pipeline.alphaAntialiasing);

/** A game's Compatibility renderer builds no line index: only the editor asks (`mesh_storage.cpp:289`). */
export const drawsLines = (pipeline: SpatialPipeline, renderer: Renderer): boolean =>
  pipeline.usesWireframe && pipeline.pointDraw === null && renderer !== 'gl_compatibility';

/** Godot's pipeline (`scene_shader_forward_clustered.cpp:343-447`) as draw state. */
export function applySpatialPipeline(
  material: THREE.Material,
  pipeline: SpatialPipeline,
  isFaded: boolean
): void {
  // render_forward_clustered.cpp:4718
  const isAlphaPass = isFaded || usesAlphaPass(pipeline);
  Object.assign(material, isAlphaPass ? alphaPassBlendState(pipeline) : { blending: THREE.NoBlending });
  material.transparent = isAlphaPass;
  material.alphaToCoverage = isAlphaPass && turnsOnAlphaToCoverage(pipeline.alphaAntialiasing);
  material.depthTest = pipeline.depthTest !== 'disabled';
  // `scene_shader_forward_clustered.cpp:355-358`, turned round for GL's depth, which is not reversed.
  material.depthFunc = pipeline.depthTest === 'inverted' ? THREE.GreaterDepth : THREE.LessEqualDepth;
  material.depthWrite = material.depthTest && depthWrites(pipeline.depthDrawMode, isAlphaPass);
  // Vulkan culls polygons only, so no point is culled: the emulated quads draw both sides.
  material.side = pipeline.pointDraw ? THREE.DoubleSide : CULL_SIDES[pipeline.cullMode];
  // three draws a transparent DoubleSide material back faces first, in a second draw; Godot draws once.
  material.forceSinglePass = true;
  if (pipeline.stencil) applyGodotStencil(material, pipeline.stencil);
}

/** Godot's error for a stencil read outside the alpha pass (`render_forward_clustered.cpp:4099`). */
export function stencilQueueError(pipeline: SpatialPipeline, path: string): string | undefined {
  const { stencil } = pipeline;
  if (!stencil || !(stencil.flags & StencilFlag.READ) || usesAlphaPass(pipeline)) return undefined;
  const shown = path === '' ? '' : `(${path})`;
  return `Attempting to use a shader ${shown} that reads stencil but is not in the alpha queue. Ensure the material uses alpha blending or has depth_draw disabled or depth_test disabled.`;
}

function alphaPassBlendState(pipeline: SpatialPipeline): MaterialBlendState {
  const mode = pipeline.alphaAntialiasing;
  return turnsOnAlphaToCoverage(mode) ? alphaToCoverageBlendState(mode) : godotBlendState(pipeline.blendMode);
}

/** `depth_draw_opaque` writes depth in the opaque pass only (`scene_shader_forward_clustered.cpp:443`). */
function depthWrites(depthDrawMode: EnumValue<typeof DepthDrawMode>, isAlphaPass: boolean): boolean {
  if (depthDrawMode === DepthDrawMode.DISABLED) return false;
  return depthDrawMode === DepthDrawMode.ALWAYS || !isAlphaPass;
}
