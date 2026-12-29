import type { Node } from 'three/webgpu';
import type { MultiMeshFormat } from '../../godot/scene/multiMesh.js';
import type { ProgramResources } from '../template/emitTemplate.js';
import type { BlockMemberWriter } from '../template/templateBlock.js';
import type { TemplateBuffers } from '../template/templateBuffers.js';
import type { ProgramTemplate } from '../template/linkedProgram.js';
import type { Specialisation } from '../template/specialisation.js';
import type { ClipStep } from '../template/vulkanStage.js';
import type { Vec4 } from '../tslTypes.js';
import type { BindTexture } from '../uniforms/passTextures.js';
import type { SpecialisedRender } from './packedSpecialisation.js';
import type { EmittedStages } from './emittedStages.js';
import type { ElementFrame } from './sceneElements.js';
import type { SpatialScene } from './spatialBindings.js';
import type { SpatialPipeline } from './spatialPipeline.js';
import type { SpatialOptions, TranspiledSpatial } from './transpileSpatial.js';
import type { AxisBlend } from './blendShapeVertex.js';

/** How a template's clip position and fragment built-ins read in GL, which three draws with. */
export interface ClipConvention {
  /** The vertex stage's `gl_Position` as GL's, after `step`, keeping the template's own in `clip`. */
  position(vertex: Node, clip: Vec4, step?: ClipStep | null): Node;
  /** The template's `gl_FragCoord` from its own clip position. */
  fragCoord(clip: Vec4): Node;
  /** The template's `gl_PointCoord`. */
  pointCoord(): Node;
}

/** Writers for the scene blocks in one template layout. */
export type SceneWriters = ReadonlyMap<string, BlockMemberWriter>;

/** A later stage takes only the new inputs, to keep earlier edits in the hook. */
export type SceneTargets = Pick<TranspiledSpatial, 'uniforms' | 'blocks' | 'textures'>;

/** One set of scene inputs in a pass slot. A new write of a mutable record replaces it. */
export interface SceneWrite {
  readonly slot: object;
  readonly scene: SpatialScene;
  elements?: ElementFrame;
}

/** What a frame writes into a program of the template, and when. */
export interface SceneBindings {
  readonly passBlocks: readonly string[];
  /** A direct call writes all inputs. A pass supplies writers and textures at first use. */
  write(
    spatial: TranspiledSpatial,
    scene: SpatialScene,
    writers?: SceneWriters | null,
    bind?: BindTexture | null,
    pass?: SceneWrite,
    targets?: SceneTargets
  ): void;
  /** Left out by a template whose specialisations the scene alone sets. */
  specialise?(spatial: TranspiledSpatial, render: SpecialisedRender): void;
  /** Drops scene features from a program past the device's texture units. Left out with none to drop. */
  fit?(spatial: TranspiledSpatial, samplers: number, limit: number, rebuild: () => number): boolean;
}

/** The colour pass of one material, which a template draws in one pass or blends from several. */
export interface ColourPasses {
  readonly stages: EmittedStages;
  readonly resources: ProgramResources;
  readonly pipeline: SpatialPipeline;
}

/** The later light passes of a material whose blend mode no single draw carries. */
export interface UnfoldedPasses {
  /** Whether the material's blend leaves its later passes out of `frameColour`. */
  isUnfolded(pipeline: SpatialPipeline): boolean;
  /** The linear colour the second draw adds, or nothing while the render keys no later pass. */
  colour(passes: ColourPasses): Node | null;
}

/** A renderer's scene template, which a spatial shader links into. */
export interface SpatialTemplate {
  /** The colour pass. */
  readonly colour: ProgramTemplate;
  /** The defines of the depth variant, which the prepass and a shadow draw. */
  readonly depthDefines: string;
  /** The defines of the depth variant a paraboloid shadow draws, null for none. */
  readonly paraboloidDefines: string | null;
  /** The defines of the depth variant that also writes the normal-roughness buffer, null for none. */
  readonly normalRoughnessDefines: string | null;
  /** The defines of the colour variant that writes diffuse and specular light apart, null for none. */
  readonly separateSpecularDefines: string | null;
  readonly clip: ClipConvention;
  /** The uniform the depth variant cuts alpha at. */
  readonly prepassThreshold: string;
  /** Whether a `source_color` uniform or texture reaches the shader in linear. */
  readonly usesLinearColors: boolean;
  /** Binds the template's own textures and folds its first specialisation, before the first emit. */
  prepare(resources: ProgramResources, options: SpatialOptions): void;
  /** The colour pass's defines under the specialisation values now. */
  colourDefines(specialisations: ReadonlyMap<string, Specialisation>, pipeline: SpatialPipeline): string;
  /** Writes each draw's object into the emitted program. */
  bindDraws(resources: ProgramResources, options: SpatialOptions): void;
  /** The colour the previewer's linear frame takes from the colour pass's stages. */
  frameColour(passes: ColourPasses): Node;
  /** The light passes a blend cannot fold into `frameColour`, which a second draw adds; absent for none. */
  readonly unfoldedPasses?: UnfoldedPasses;
  /** A template that reads MultiMesh instances as vertex inputs; absent where the template reads the rows. */
  readonly instancing?: InstancedVariants;
  /** The driver's blend of a normal and a tangent; absent for the Forward+ compute's. */
  readonly axisBlend?: AxisBlend;
  readonly bindings: SceneBindings;
}

/** The variant defines and vertex inputs a MultiMesh draw adds to every variant. */
export interface InstancedVariants {
  readonly defines: string;
  inputs<V>(
    buffers: TemplateBuffers,
    inputs: ReadonlyMap<string, V>,
    format: MultiMeshFormat
  ): Map<string, V>;
}
