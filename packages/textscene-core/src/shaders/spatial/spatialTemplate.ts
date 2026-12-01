import type { Node } from 'three/webgpu';
import type { ProgramResources } from '../template/emitTemplate.js';
import type { ProgramTemplate } from '../template/linkedProgram.js';
import type { Specialisation } from '../template/specialisation.js';
import type { ClipStep } from '../template/vulkanStage.js';
import type { Vec4 } from '../tslTypes.js';
import type { SpecialisedRender } from './packedSpecialisation.js';
import type { EmittedStages } from './emittedStages.js';
import type { SpatialScene } from './spatialBindings.js';
import type { SpatialPipeline } from './spatialPipeline.js';
import type { SpatialOptions, TranspiledSpatial } from './transpileSpatial.js';

/** How a template's clip position and fragment built-ins read in GL, which three draws with. */
export interface ClipConvention {
  /** The vertex stage's `gl_Position` as GL's, after `step`, keeping the template's own in `clip`. */
  position(vertex: Node, clip: Vec4, step?: ClipStep | null): Node;
  /** The template's `gl_FragCoord` from its own clip position. */
  fragCoord(clip: Vec4): Node;
  /** The template's `gl_PointCoord`. */
  pointCoord(): Node;
}

/** What a frame writes into a program of the template, and when. */
export interface SceneBindings {
  write(spatial: TranspiledSpatial, scene: SpatialScene): void;
  specialise(spatial: TranspiledSpatial, render: SpecialisedRender): void;
  /** A uniform every vertex stage of the template reads, whose object update runs before each draw. */
  readonly drawHook: string;
}

/** The colour pass of one material, which a template draws in one pass or blends from several. */
export interface ColourPasses {
  readonly stages: EmittedStages;
  readonly resources: ProgramResources;
  readonly pipeline: SpatialPipeline;
}

/** A renderer's scene template, which a spatial shader links into. */
export interface SpatialTemplate {
  /** The colour pass. */
  readonly colour: ProgramTemplate;
  /** The defines of the depth variant, which the prepass and a shadow draw. */
  readonly depthDefines: string;
  readonly clip: ClipConvention;
  /** The uniform the depth variant cuts alpha at. */
  readonly prepassThreshold: string;
  /** Binds the template's own textures and folds its first specialisation, before the first emit. */
  prepare(resources: ProgramResources, options: SpatialOptions): void;
  /** The colour pass's defines under the specialisation values now. */
  colourDefines(specialisations: ReadonlyMap<string, Specialisation>, pipeline: SpatialPipeline): string;
  /** Writes each draw's object into the emitted program. */
  bindDraws(resources: ProgramResources, options: SpatialOptions): void;
  /** The colour the previewer's linear frame takes from the colour pass's stages. */
  frameColour(passes: ColourPasses): Node;
  readonly bindings: SceneBindings;
}
