/** What a frame profile publishes: one window's frames, averaged per frame. */

import type { RecordedDevice } from './recordedDevice.js';
import type { ResourceStats } from './resources/renderResources.js';
import type { JobReport } from './jobRecorder.js';

/** The render steps a frame profile times, in the order the overlay lists them. */
export const RENDER_STEPS = [
  'Particles',
  'SubViewports',
  'Sky radiance',
  'Reflection probes',
  '2D lights',
  '2D shadow atlas',
  '2D SDF',
  'Canvas records',
  'World transforms',
  'Visibility ranges',
  'Camera cull',
  'Occlusion culling',
  'Scene draw',
  'Depth prepass',
  'Normal-roughness prepass',
  'Depth for SSAO and SSIL',
  'Back buffer copy',
  'Screen-space ambient occlusion',
  'Screen-space indirect lighting',
  'Screen-space reflection',
  'Subsurface scattering',
  'Shadows',
  'Fog',
  'Compositor',
  'Canvas groups',
  'Canvas copy',
] as const;

export type RenderStep = (typeof RENDER_STEPS)[number];

/** The steps whose work includes the canvas's own draw of its scene, as the compositor's scene pass. */
export const WRAPS_CANVAS_DRAW: ReadonlySet<RenderStep> = new Set<RenderStep>(['Compositor']);

/** A render step, or the frame's own time outside every step. */
export type StepKey = RenderStep | 'Other';

export interface StepStats {
  step: StepKey;
  /** The step's own CPU time per frame, without the steps nested in it. */
  cpuMs: number;
  /** The step's own GPU time per frame, or null while no GPU result has arrived. */
  gpuMs: number | null;
  /** Only recordings group each step's segments by completed frame. */
  gpuSpread?: StepGpuSpread | null;
  /** How many times the step ran per frame. */
  runsPerFrame: number;
  /** The step's own draw calls per frame, without those of the steps nested in it. */
  drawCallsPerFrame: number;
  /** WebGL primitives submitted by this step, including internal passes and instances. */
  trianglesPerFrame: number;
  linesPerFrame: number;
  pointsPerFrame: number;
}

export interface FrameStats {
  jobs?: JobReport;
  /** The live resources observed since Performance was enabled, sampled at the end of this window. */
  resources?: ResourceStats;
  fps: number;
  /** The mean interval between frames. */
  frameMs: number;
  /** The mean CPU time from the frame's start to the end of its last render. */
  cpuMs: number;
  /** The mean draw calls of the frame, over every render in it. */
  drawCallsPerFrame: number;
  /** Mean surfaces drawn across the canvas and each shadow view, as in Godot's editor monitor. */
  objectsPerFrame: number;
  /** The mean primitives of Godot's editor monitor: those of the surfaces the canvas draw draws. */
  primitivesPerFrame: number;
  /** The programs the renderer holds at the window's end: each one is a compile the scene paid for. */
  programs: number;
  /** The GPU and per-step times, present only while `show.performance` is on: they cost a query per step. */
  timings?: FrameTimings;
}

export interface FrameTimings {
  /** The mean GPU time of the frame's commands, or null without a whole frame result. */
  gpuMs: number | null;
  /** Mean GPU time divided by the mean frame interval. Late results can give a ratio above one. */
  gpuBusyShare: number | null;
  /** Frames with all GPU results. With `drawsOnly`, these cover draws, clears and framebuffer blits. */
  gpuSamples: number;
  /** False when the context offers no timer query, so every GPU time stays null. */
  hasGpuTimer: boolean;
  /** The mean texture uploads of the frame: each `texImage` and `texSubImage` call of the context. */
  uploadsPerFrame: number;
  /** Mean texels uploaded per frame. Repeated writes count each time, null allocations add none. */
  uploadedTexelsPerFrame: number;
  /** A bind or a reservation without source data transfers no uniform values. */
  uniformBufferUploadsPerFrame: number;
  /** A partial write counts only the requested source range. */
  uniformBufferBytesPerFrame: number;
  /** Times the renderer collects the camera and environment for spatial shaders. */
  spatialSceneReadsPerFrame: number;
  /** Shared scene blocks the renderer packs, including those that later programs declare. */
  spatialBlockPacksPerFrame: number;
  /** World matrices refreshed by the 3D scene update across all views. */
  worldTransformsPerFrame: number;
  /** Rows written or cleared in the packed world bounds, including changes measured before the scan. */
  boundsUpdatesPerFrame: number;
  /** Geometry instances tested against a camera, once per view. */
  boundsTestedPerFrame: number;
  /** Frustum hits before visibility ranges and occlusion. */
  boundsInViewPerFrame: number;
  /** Caster draws only. Copies and atlas refills issue other draws during the Shadows step. */
  shadowDrawCallsPerFrame: number;
  /** One object for each submitted surface in each shadow view, even in an instanced draw. */
  shadowObjectsPerFrame: number;
  /** The writes of the combined instance records for all shadow views. */
  shadowRecordUploadsPerFrame: number;
  shadowRecordBytesPerFrame: number;
  /** Redrawn omni, spot and area maps, including colour rebuilds. A cube or paraboloid pair counts once. */
  positionalShadowUpdatesPerFrame: number;
  /** Current visible maps the scheduler reuses. It skips cubes with autoUpdate and needsUpdate both off. */
  positionalShadowReusesPerFrame: number;
  /** The subset of updates culled to the camera on the first frame after a change. */
  tightShadowUpdatesPerFrame: number;
  /** Atlas writes over all views, one per atlas drawn. Reused positional maps add no writes. */
  depthOnlyShadowPassesPerFrame: number;
  colourShadowPassesPerFrame: number;
  /** GPU particle simulations submitted per frame, including steps between renders. */
  particleStepsPerFrame: number;
  /** Pose readbacks issued per frame. One read can follow several fixed steps. */
  particleReadbacksPerFrame: number;
  /** The mean React renders of the scene tree, which a frame's own CPU time leaves out. At rest it is 0. */
  sceneRendersPerFrame: number;
  /**
   * The steps that ran in the window or had a GPU result arrive in it, in `RENDER_STEPS` order,
   * then Other.
   */
  steps: readonly StepStats[];
}

/** The source of a draw, clear or framebuffer blit. */
export interface DrawSource {
  step: StepKey;
  /** The object's name, named ancestor or type. A clear or blit is Clear or Blit, an overlay its node. */
  object: string;
  /** The material name or type, the cleared target or the attachments and size of a blit. */
  material: string;
  /** The requested destination rectangle and buffers. Scissor and clipping can reduce the actual area. */
  blit?: { width: number; height: number; colour: boolean; depth: boolean; stencil: boolean };
}

/** A GPU time over a recording's frames: the median and the 10th and 90th percentiles, in ms. */
export interface GpuSpread {
  medianMs: number;
  lowMs: number;
  highMs: number;
}

export interface StepGpuSpread extends GpuSpread {
  /** Mean cost of this step in frames at or above the whole recording's 90th percentile GPU time. */
  slowFrameMeanMs: number;
}

export interface DrawStats extends DrawSource {
  /** The GPU time per frame of every call from this source, or null while no GPU result has arrived. */
  gpuMs: number | null;
  /** Over the frames that drew this source, or null while no GPU result has arrived. */
  gpuSpread: GpuSpread | null;
  callsPerFrame: number;
}

export interface RecordingStall {
  recordedFrames: number;
  expectedFrames: number;
  reason: string;
}

/** What a recording of one canvas answers: the overlay's numbers, averaged over its own frames. */
export interface FrameRecording extends FrameStats {
  frames: number;
  /** Saturated recordings include extra frames between display ticks. */
  mode: 'display' | 'saturated';
  displayTicks: number;
  /** Requested draws per tick, including the regular draw. The last tick can be partial. */
  framesPerDisplayFrame: number;
  /** Draws at the same load before measurement began, excluded from all frame totals. */
  warmupFrames: number;
  /** Minimum warm-up duration. The timed frames start at the next display tick. */
  warmupMs: number;
  device: RecordedDevice;
  timings: FrameTimings & {
    /** Recorded frames with queries still in flight when the report was completed. */
    gpuPending: number;
    /** Frames without usable queries on a context with timer support. */
    gpuDropped: number;
  };
  /** The spread of whole frame GPU times, or null without a whole frame result. */
  gpuSpread: GpuSpread | null;
  /** Optional performance.now() starts and durations for matching CPU samples to measured frames. */
  cpuFrames?: { startMs: readonly number[]; durationMs: readonly number[] };
  /** This recording omits the GPU time between draws. Frame and step GPU times are null. */
  drawsOnly?: true;
  /** The recorder counted framebuffer blits, even if the window contained none. */
  blitsRecorded?: true;
  /** Draws, clears and blits, slowest first. Each call costs its own GPU query when timers are available. */
  draws?: readonly DrawStats[];
  /** The `performance.now()` of the last recorded frame, on the clock of the thread that drew it. */
  lastFrameAt: number;
  /** Present when the view stopped drawing first: `frames` counts only the frames recorded. */
  stall?: RecordingStall;
  /** Why a run that times draws has none for this view. */
  noDrawsReason?: string;
  /** A run can measure draw calls in a second recording with its own late and missing results. */
  drawCoverage?: Pick<
    FrameRecording['timings'],
    'hasGpuTimer' | 'gpuSamples' | 'gpuPending' | 'gpuDropped'
  > & {
    stall?: RecordingStall;
  };
}
