/**
 * The frame profile: the CPU time, GPU time and draw calls of each render step on one renderer,
 * averaged over a window of frames and published. While no profile runs on a renderer, a step marker
 * is one map lookup and records nothing.
 */

import { sameData } from '../../utils/sameData.js';
import type { ViewQuality } from '@textscene/utils/viewShow';
import type * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import { GpuTimer } from './gpuTimer.js';
import { checkSaturation, framesForGpuTime } from './saturation.js';
import { RenderResources } from './resources/renderResources.js';
import { pageDrawsWithout } from './drawnWithout.js';
import { frameRecorders } from './frameRecorders.js';
import {
  RENDER_STEPS,
  type DrawSource,
  type FrameRecording,
  type FrameStats,
  type RenderStep,
  type StepKey,
} from './frameStats.js';
import { add, statsOf, WindowSums } from './windowSums.js';
import { recordedDevice, type RecordedDevice } from './recordedDevice.js';
import { spatialBlockPacks } from '../../shaders/pipeline/scenePass.js';
import { glRendererName } from '../../shaders/pipeline/glRendererName.js';
import { countTextureUploads } from './textureUploads.js';
import type { JobView } from './jobRecorder.js';
import { countUniformBufferUploads } from './resources/uniformBufferUploads.js';
import {
  addDrawGpuTime,
  countDraw,
  DrawSources,
  Recording,
  RecordingStalledError,
  timeEachBlit,
  timeEachDraw,
  type DrawnPart,
  type RecordOptions,
} from './frameRecording.js';

/**
 * Twice a second: the digits stay readable, and the overlay re-renders rarely enough to leave the
 * frames it measures alone.
 */
const STATS_WINDOW_MS = 500;

interface FrameDriver {
  canAdvance(): boolean;
  advance(timestamp: number): void;
}

/** What a GPU query times: one step's own work, or one draw call in it. */
interface Segment {
  readonly step: StepKey;
  readonly draw: DrawSource | null;
}

const STEP_SEGMENTS = new Map<StepKey, Segment>(
  [...RENDER_STEPS, 'Other' as const].map((step) => [step, { step, draw: null }])
);

/** Written only by `start` and `Profile.stop`. A Map, not a WeakMap, so `recordFrames` reaches each. */
const profiles = new Map<THREE.WebGLRenderer, Profile>();

/**
 * @canonical Run a frame profile step around a synchronous draw.
 * @perFrame
 */
export function withFrameStep<A>(
  renderer: THREE.WebGLRenderer,
  step: RenderStep | null,
  draw: (arg: A) => void,
  arg?: A
): void {
  const profile = profiles.get(renderer);
  if (profile && step !== null) profile.runSegment(profile.beginStep(step), draw, arg as A);
  else draw(arg as A);
}

/**
 * Count the camera once at its render list, which runs even when the view has no registered bounds.
 * @perFrame
 */
export function withBoundsScan<A>(renderer: THREE.WebGLRenderer, scan: (arg: A) => void, arg: A): void {
  const profile = profiles.get(renderer);
  if (profile) profile.runSegment(profile.beginSegment('Camera cull'), scan, arg);
  else scan(arg);
}

/** @perFrame */
export function beginCameraCull(renderer: THREE.WebGLRenderer): StepKey | null {
  return profiles.get(renderer)?.beginStep('Camera cull') ?? null;
}

/** @perFrame */
export function endCameraCull(renderer: THREE.WebGLRenderer, outer: StepKey | null): void {
  if (outer !== null) profiles.get(renderer)?.endStep(outer);
}

/**
 * The innermost step open on `renderer`, or null with none open or no profile running.
 * @perFrame
 */
export function innermostStep(renderer: THREE.WebGLRenderer): RenderStep | null {
  return profiles.get(renderer)?.innermostStep() ?? null;
}

/**
 * @canonical The texture job recorder for a draw on this renderer
 * @perFrame
 */
export function jobUploadsOf(renderer: THREE.WebGLRenderer): JobView['uploads'] | undefined {
  return profiles.get(renderer)?.jobs?.uploads;
}

/** Counts one render of the scene tree on `renderer`, a React commit that runs outside every frame. */
export function countSceneRender(renderer: THREE.WebGLRenderer): void {
  profiles.get(renderer)?.countEvent('sceneRenders');
}

/** @perFrame */
export function countSpatialSceneRead(renderer: THREE.WebGLRenderer): void {
  profiles.get(renderer)?.countEvent('spatialSceneReads');
}

type CullEvent = 'worldTransforms' | 'boundsUpdates' | 'boundsTested' | 'boundsInView';

/** @perFrame */
export function countWorldTransforms(renderer: THREE.WebGLRenderer, writes: number): void {
  profiles.get(renderer)?.countEvent('worldTransforms', writes);
}

/** @perFrame */
export function countCameraBounds(
  renderer: THREE.WebGLRenderer,
  updates: number,
  tested: number,
  inside: number
): void {
  const profile = profiles.get(renderer);
  if (!profile) return;
  profile.countEvent('boundsUpdates', updates);
  profile.countEvent('boundsTested', tested);
  profile.countEvent('boundsInView', inside);
}

type ShadowEvent =
  | 'positionalShadowUpdates'
  | 'positionalShadowReuses'
  | 'shadowRecordUploads'
  | 'shadowRecordBytes'
  | 'tightShadowUpdates'
  | 'depthOnlyShadowPasses'
  | 'colourShadowPasses';

/**
 * Count one update of an atlas, regardless of the number of slots or caster draws.
 * @perFrame
 */
export function countShadowAtlas(renderer: THREE.WebGLRenderer, colour: boolean): void {
  profiles.get(renderer)?.countEvent(colour ? 'colourShadowPasses' : 'depthOnlyShadowPasses');
}

/** Count lights separately from the shadow step's caster draws, which also include the sun. */
export function countPositionalShadows(
  renderer: THREE.WebGLRenderer,
  redraws: number,
  reused: number,
  tight: number
): void {
  const profile = profiles.get(renderer);
  if (!profile) return;
  profile.countEvent('positionalShadowUpdates', redraws);
  profile.countEvent('positionalShadowReuses', reused);
  profile.countEvent('tightShadowUpdates', tight);
}

type ParticleEvent = 'particleSteps' | 'particleReadbacks';

/** A fixed step or read can run between frames, outside the timed Particles step. */
export function countParticleWork(renderer: THREE.WebGLRenderer, event: ParticleEvent): void {
  profiles.get(renderer)?.countEvent(event);
}

/** Whether this frame on `renderer` draws without `part`: the page asks by `?without`, or a recording. */
export function drawsWithout(renderer: THREE.WebGLRenderer, part: DrawnPart): boolean {
  return pageDrawsWithout(part) || (profiles.get(renderer)?.drawsWithout(part) ?? false);
}

/**
 * Opens the view's own draw of its scene, whose shadow pass draws count as objects, in the open frame.
 * @perFrame
 */
export function openViewDraw(renderer: THREE.WebGLRenderer): void {
  profiles.get(renderer)?.openViewDraw();
}

/**
 * Counts one object per shadow draw. Each repeated draw also counts its other members.
 * @perFrame
 */
export function countShadowDraws(renderer: THREE.WebGLRenderer, draw: () => void): void {
  const drawCallsAtStart = renderer.info.render.calls;
  draw();
  profiles.get(renderer)?.countShadowDraws(renderer.info.render.calls - drawCallsAtStart);
}

/** Count the extra objects of the shadow draws and the bytes uploaded for all lists together. */
export function countShadowRecords(renderer: THREE.WebGLRenderer, extra: number, bytes: number): void {
  const profile = profiles.get(renderer);
  if (!profile) return;
  if (extra) profile.countShadowDraws(0, extra);
  if (bytes > 0) {
    profile.countEvent('shadowRecordUploads');
    profile.countEvent('shadowRecordBytes', bytes);
  }
}

/**
 * Closes the view's draw, with the objects and primitives of the surfaces it drew.
 * @perFrame
 */
export function closeViewDraw(renderer: THREE.WebGLRenderer, objects: number, primitives: number): void {
  profiles.get(renderer)?.closeViewDraw(objects, primitives);
}

type Publish = (stats: FrameStats) => void;

/**
 * Starts a profile on `renderer` that calls `publish` once a window of frames has passed. The caller
 * marks each frame with `beginFrame` and `endFrame`, and owns `stop`. A second start on the same
 * renderer replaces the first.
 * @notPerFrame a profile starts once when the profiler mounts
 */
export function startFrameCount(
  renderer: THREE.WebGLRenderer,
  publish: Publish,
  now: () => number = () => performance.now(),
  driver?: FrameDriver,
  jobs?: JobView
): FrameProfile {
  return start(renderer, () => new Profile(renderer, publish, now, driver, jobs));
}

/** Stops the running profile first, so the new one reads the renderer as its owner left it. */
function start(renderer: THREE.WebGLRenderer, create: () => Profile): Profile {
  profiles.get(renderer)?.stop();
  const profile = create();
  profiles.set(renderer, profile);
  return profile;
}

/** A running profile. Its starter marks each frame and stops it. */
export interface FrameProfile {
  setQuality(quality: ViewQuality): void;
  setJobs(jobs?: JobView): void;
  /** Opens a frame at `timestamp`, the animation frame's time. */
  beginFrame(timestamp: number): void;
  /** Closes the frame, with every step still open in it. */
  endFrame(): void;
  /** Adds the GPU and step timings to each window from now, without restarting the count. */
  startTimings(): void;
  stopTimings(): void;
  stop(): void;
}

/** @canonical The devices of views this thread draws, including ones with Performance off */
export function localViewDevices(): RecordedDevice[] {
  return Array.from(profiles.values(), (profile) => profile.device());
}

/** The overlay's numbers over `options.frames` frames, per view with Performance on. Rejects with none on. */
export async function recordFrames(options: RecordOptions = {}): Promise<FrameRecording[]> {
  const remote = frameRecorders().map((recorder) => recorder.recordFrames(options));
  const local = remote.length > 0 && !hasTimedViews() ? [] : recordViews(timedProfiles(), options);
  const views = (await Promise.all([local, ...remote])).flat();
  if (views.length === 0) throw noTimedView();
  return views;
}

/**
 * Whether a view this thread draws has Performance on.
 *
 * @canonical Whether a view this thread draws has Performance on
 */
export function hasTimedViews(): boolean {
  return [...profiles.values()].some((profile) => profile.isTimed);
}

/** Check every view before any starts. A failed view also stops its peers spending extra frames. */
async function recordViews(timed: readonly Profile[], options: RecordOptions): Promise<FrameRecording[]> {
  const { saturate = false } = options;
  checkSaturation(saturate);
  const counts = timed.map((profile) => profile.checkMode(saturate));
  const recordings = timed.map((profile, i) => profile.record(options, counts[i]!));
  try {
    return await Promise.all(recordings.map((recording) => recording.result));
  } catch (error) {
    for (const recording of recordings) {
      if (!recording.isSettled) recording.fail('another view stopped recording');
    }
    throw error;
  }
}

/** What runs over a run's first recordings: it starts before them, then ends with them or is cancelled. */
export interface OverFrames<T> {
  end(views: readonly FrameRecording[]): Promise<T>;
  cancel(): void;
}

/** Each timed view's frames, then its draws over as many: `overFrames` ends and settles before the draws. */
export async function recordFramesThenDraws<T>(
  frames: number,
  startOverFrames: () => OverFrames<T>
): Promise<{ views: FrameRecording[]; overFrames: T }> {
  const timed = timedProfiles();
  const overFrames = startOverFrames();
  let views: FrameRecording[];
  try {
    views = await recordViews(timed, { frames, keepFramesOnStall: true });
  } catch (error) {
    overFrames.cancel();
    throw error;
  }
  const overFramesResult = await overFrames.end(views);
  // A view that stopped drawing would stall the draw recording too.
  if (views.some((view) => view.stall))
    return {
      views: withoutDraws(views, 'a view stopped drawing in the first recording'),
      overFrames: overFramesResult,
    };
  let drawn: FrameRecording[];
  try {
    drawn = await recordViews(timed, { frames, draws: 'only', waitForGpu: true, keepFramesOnStall: true });
  } catch (error) {
    if (!(error instanceof RecordingStalledError)) throw error;
    const { recordedFrames, expectedFrames, reason } = error.stall;
    const noDrawsReason = `the draw recording got ${recordedFrames} of ${expectedFrames} frames: ${reason}`;
    return { views: withoutDraws(views, noDrawsReason), overFrames: overFramesResult };
  }
  return {
    views: views.map((view, index) => {
      const { draws, blitsRecorded, timings, device, stall } = drawn[index]!;
      if (!sameData(view.device.quality, device.quality)) throw new Error('Preview quality changed');
      const { hasGpuTimer, gpuSamples, gpuPending, gpuDropped } = timings;
      const drawCoverage = { hasGpuTimer, gpuSamples, gpuPending, gpuDropped, ...(stall && { stall }) };
      return { ...view, draws, blitsRecorded, drawCoverage };
    }),
    overFrames: overFramesResult,
  };
}

function withoutDraws(views: readonly FrameRecording[], noDrawsReason: string): FrameRecording[] {
  return views.map((view) => ({ ...view, noDrawsReason }));
}

export function noTimedView(): Error {
  return new Error('expected a view with Performance on in its View menu, got none');
}

function timedProfiles(): Profile[] {
  const timed = [...profiles.values()].filter((profile) => profile.isTimed);
  if (timed.length === 0) throw noTimedView();
  return timed;
}

function settled(recording: Recording): boolean {
  return recording.isSettled;
}

function complete(recording: Recording): boolean {
  return recording.isComplete();
}

function activeCount(recordings: readonly Recording[], warming = false): number {
  for (let i = 0; i < recordings.length; i++) {
    const recording = recordings[i]!;
    if (!recording.isSettled && (!warming || recording.warmupFrames > 0))
      return recording.framesPerDisplayFrame;
  }
  return 0;
}

function onlyDraws(recording: Recording): boolean {
  return recording.drawsOnly;
}

function timesDraws(recording: Recording): boolean {
  return recording.timesDraws && !recording.isSettled;
}

class Profile implements FrameProfile {
  private quality?: ViewQuality;
  private extraFramesQueued = false;
  private drawingExtraFrame = false;
  private sums = new WindowSums();
  private windowDisplayIntervals = 0;
  private displayIntervalMs = 0;
  private automaticCount: number | null = null;
  /** Starts at a display tick, after the warm-up for a saturated recording. */
  private readonly starting: Recording[] = [];
  /** Filled from `starting` at each frame's start: a finished recording leaves at once, a failed one then. */
  private recordings: Recording[] = [];
  /** GPU samples can arrive after the last measured frame, when the view draws at display speed. */
  private readonly gpuRecordings: Recording[] = [];
  private drawSources?: DrawSources;
  private stopBlits?: () => void;
  // Job sampling and per-draw timing share one bracket around each draw.
  private unhookDraws: (() => void) | null = null;
  /** Whether a recording in this frame times draws: the hook does nothing while none does. */
  private isTimingDraws = false;
  private drawsOnly = false;
  /** The `beginFrame` timestamp the window opened at, null before the first frame. */
  private windowStart: number | null = null;
  private lastTimestamp: number | null = null;
  private isFrameOpen = false;
  /** Increases at each frame start, across both published windows and recording boundaries. */
  private frameNumber = 0;
  private frameStart = 0;
  private isViewDrawOpen = false;
  private resources: RenderResources | null = null;
  /** The step whose own time runs now, and the clock reading and draw count it started at. */
  private current: StepKey = 'Other';
  private segmentStart = 0;
  private readonly segmentStartDraws = { calls: 0, triangles: 0, lines: 0, points: 0 };
  /** Written only by `startTimings` and `stopTimings`. */
  private gpu: GpuTimer<Segment> | null = null;
  private stopTextures?: () => void;
  private stopUniforms?: () => void;
  private unbind?: () => void;
  jobs?: JobView;
  /** The GPU frame `collect` hands over: written by `addGpuTime`, cleared by `endGpuFrame`. */
  private gpuFrameNs = 0;
  private readonly gpuFrameDrawNs = new Map<DrawSource, number>();
  /** Written only by `startTimings` and `stopTimings`: `recordFrames` reads it. */
  isTimed = false;
  private packsAtStart = 0;
  private readonly wasAutoReset: boolean;
  /** Read before a recording, as the read waits for every queued frame. Null while the context is lost. */
  private gpuName: string | null;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly publish: Publish,
    private readonly now: () => number,
    private readonly driver?: FrameDriver,
    jobs?: JobView
  ) {
    // three zeroes the count at each render's start (r187 `WebGLRenderer.js:1744`), so a frame of several
    // renders keeps only its last one's. The profile zeroes it per frame instead.
    this.wasAutoReset = renderer.info.autoReset;
    renderer.info.autoReset = false;
    this.gpuName = glRendererName(renderer.getContext() as WebGL2RenderingContext);
    this.setJobs(jobs);
  }

  setJobs(jobs?: JobView): void {
    if (jobs === this.jobs) return;
    this.unbind?.();
    this.jobs = jobs;
    this.unbind = jobs?.uploads.bind(this.renderer);
    this.watchTextures();
    if (jobs) this.watchDraws();
    else if (!this.isTimingDraws && !this.starting.some(timesDraws)) this.releaseDraws();
  }

  private watchTextures(): void {
    if (!this.jobs && !this.isTimed) {
      this.stopTextures?.();
      this.stopTextures = undefined;
      return;
    }
    if (this.stopTextures) return;
    const count = this.onUpload(addTextureUpload);
    this.stopTextures = countTextureUploads(
      this.renderer.getContext() as WebGL2RenderingContext,
      (texels) => {
        if (this.isTimed) count(texels);
      },
      () => this.jobs?.uploads
    );
  }

  /** @perFrame */
  beginFrame(timestamp: number): void {
    if (profiles.get(this.renderer) !== this) return;
    if (this.isFrameOpen) this.endFrame();
    // A display tick has only one timestamp. Sample the same clock at every frame in a burst.
    if (this.isTimed && !this.drawingExtraFrame && this.activeCount() > 1) {
      timestamp = this.now();
    }
    if (this.lastTimestamp !== null) {
      // The first regular display timestamp can predate the final extra frame.
      timestamp = Math.max(timestamp, this.lastTimestamp);
      if (!this.drawingExtraFrame) this.windowDisplayIntervals++;
      const intervalMs = timestamp - this.lastTimestamp;
      for (let i = 0; i <= this.recordings.length; i++) {
        const sums = this.sumsAt(i);
        sums.intervals += 1;
        sums.intervalMs += intervalMs;
      }
    }
    if (this.gpu && !this.drawingExtraFrame) {
      this.sums.gpuFrames += this.gpu.collect(this.addGpuTime, this.endGpuFrame);
      if (this.gpuRecordings.length) this.collectRecordings(this.gpu);
    }
    if (!this.drawingExtraFrame && (this.starting.length || this.recordings.some(settled)))
      this.startRecordings(timestamp);
    this.windowStart ??= timestamp;
    this.lastTimestamp = timestamp;
    this.isFrameOpen = true;
    this.frameNumber++;
    this.jobs?.begin(this.frameNumber);
    this.frameStart = this.now();
    this.renderer.info.reset();
    this.current = 'Other';
    this.segmentStart = this.frameStart;
    if (this.isTimed) {
      this.startDrawCount();
      this.packsAtStart = spatialBlockPacks(this.renderer);
    }
    // Keep a query even for an empty frame so its recording can count it.
    this.gpu?.switchTo(STEP_SEGMENTS.get('Other')!);
    this.drawsOnly = this.isTimingDraws && this.recordings.length > 0 && this.recordings.every(onlyDraws);
    if (this.drawsOnly) this.gpu?.pause();
  }

  /** @perFrame */
  endFrame(): void {
    if (!this.isFrameOpen) return;
    this.endSegment();
    this.gpu?.endFrame(this.frameNumber, !this.drawingExtraFrame, this.recordings.length > 0);
    this.current = 'Other';
    this.isViewDrawOpen = false;
    this.isFrameOpen = false;
    const cpuMs = this.now() - this.frameStart;
    const drawCalls = this.renderer.info.render.calls;
    const packs = this.isTimed ? Math.max(0, spatialBlockPacks(this.renderer) - this.packsAtStart) : 0;
    for (let i = 0; i <= this.recordings.length; i++) {
      const sums = this.sumsAt(i);
      if (i)
        this.recordings[i - 1]!.markFrame(
          !this.drawingExtraFrame,
          this.lastTimestamp!,
          this.frameStart,
          cpuMs
        );
      sums.frames += 1;
      sums.cpuMs += cpuMs;
      sums.drawCalls += drawCalls;
      sums.spatialBlockPacks += packs;
    }
    if (!this.drawingExtraFrame && this.lastTimestamp! - this.windowStart! >= STATS_WINDOW_MS)
      this.publishWindow();
    if (this.recordings.some(complete)) this.finishCompleteRecordings();
    // Let every root close its normal frame before submitting extra work on this one.
    if (this.isTimed && !this.drawingExtraFrame && !this.extraFramesQueued && this.activeCount(true) > 1) {
      this.extraFramesQueued = true;
      queueMicrotask(this.drawExtraFrames);
    }
  }

  /** @perFrame */
  private readonly drawExtraFrames = (): void => {
    this.extraFramesQueued = false;
    this.drawingExtraFrame = true;
    try {
      for (let i = 1; i < this.activeCount(true); i++) {
        if (!this.driver?.canAdvance()) {
          this.failRecordings('the view stopped drawing');
          break;
        }
        const timestamp = this.now();
        this.beginFrame(timestamp);
        this.driver.advance(timestamp);
        this.endFrame();
      }
    } catch (error) {
      this.failRecordings(String(error));
      this.endFrame();
    } finally {
      this.drawingExtraFrame = false;
    }
  };

  /** @perFrame */
  runSegment<A>(outer: StepKey | null, draw: (arg: A) => void, arg: A): void {
    try {
      draw(arg);
    } finally {
      if (outer !== null) this.endStep(outer);
    }
  }

  /** @perFrame */
  beginStep(step: RenderStep): StepKey | null {
    if (this.isFrameOpen && this.isTimed)
      for (let i = 0; i <= this.recordings.length; i++) this.sumsAt(i).workOf(step).runs++;
    return this.beginSegment(step);
  }

  /** @perFrame */
  beginSegment(step: RenderStep): StepKey | null {
    if (!this.isFrameOpen) return null;
    const outer = this.current;
    this.switchTo(step);
    return outer;
  }

  /** @perFrame */
  endStep(outer: StepKey): void {
    if (this.isFrameOpen) this.switchTo(outer);
  }

  countShadowDraws(drawCalls: number, extra = 0): void {
    if (!this.isFrameOpen) return;
    const objects = drawCalls + extra;
    for (let i = 0; i <= this.recordings.length; i++) {
      const sums = this.sumsAt(i);
      if (this.isViewDrawOpen) sums.objects += objects;
      if (this.isTimed) {
        sums.shadowDrawCalls += drawCalls;
        sums.shadowObjects += objects;
      }
    }
  }

  countEvent(
    event: ParticleEvent | ShadowEvent | CullEvent | 'sceneRenders' | 'spatialSceneReads',
    count = 1
  ): void {
    if (!this.isTimed) return;
    for (let i = 0; i <= this.recordings.length; i++) this.sumsAt(i)[event] += count;
  }

  openViewDraw(): void {
    this.isViewDrawOpen = this.isFrameOpen;
  }

  closeViewDraw(objects: number, primitives: number): void {
    if (!this.isViewDrawOpen) return;
    this.isViewDrawOpen = false;
    for (let i = 0; i <= this.recordings.length; i++) {
      const sums = this.sumsAt(i);
      sums.objects += objects;
      sums.primitives += primitives;
    }
  }

  drawsWithout(part: DrawnPart): boolean {
    for (let i = 0; i < this.starting.length; i++) {
      const recording = this.starting[i]!;
      if (!recording.isSettled && recording.warmupFrames && recording.without === part) return true;
    }
    for (let i = 0; i < this.recordings.length; i++) {
      const recording = this.recordings[i]!;
      if (!recording.isSettled && recording.without === part) return true;
    }
    return false;
  }

  innermostStep(): RenderStep | null {
    return this.current === 'Other' ? null : this.current;
  }

  startTimings(): void {
    if (this.isTimed) return;
    this.isTimed = true;
    this.packsAtStart = spatialBlockPacks(this.renderer);
    this.resources = new RenderResources(this.renderer, this.now);
    this.segmentStart = this.now();
    this.startDrawCount();
    const context = this.renderer.getContext() as WebGL2RenderingContext;
    this.gpu = GpuTimer.create(context);
    if (!this.jobs) this.watchTextures();
    this.stopUniforms = countUniformBufferUploads(context, this.onUpload(addUniformBufferUpload));
  }

  private onUpload(addUpload: (sums: WindowSums, size: number) => void): (size: number) => void {
    return (size) => {
      addUpload(this.sums, size);
      for (let i = 0; i < this.recordings.length; i++) addUpload(this.recordings[i]!.sums, size);
      // Resource commits between frames count from the request, excluding an already open draw.
      if (!this.isFrameOpen)
        for (let i = 0; i < this.starting.length; i++) {
          const recording = this.starting[i]!;
          if (recording.framesPerDisplayFrame === 1) addUpload(recording.sums, size);
        }
    };
  }

  setQuality(quality: ViewQuality): void {
    if (this.quality && !sameData(this.quality, quality)) this.failRecordings('Preview quality changed');
    this.quality = quality;
  }

  stopTimings(): void {
    this.failRecordings('Performance turned off');
    this.resources?.stop();
    this.resources = null;
    this.isTimed = false;
    this.automaticCount = null;
    this.gpu?.dispose();
    this.gpu = null;
    this.stopUniforms?.();
    this.stopUniforms = undefined;
    if (!this.jobs) this.watchTextures();
  }

  stop(): void {
    this.isFrameOpen = false;
    this.failRecordings('the view closed its profile');
    this.stopTimings();
    // A replaced profile's second stop leaves the renderer to the profile that replaced it.
    if (profiles.get(this.renderer) !== this) return;
    this.setJobs();
    this.releaseDraws();
    this.renderer.info.autoReset = this.wasAutoReset;
    profiles.delete(this.renderer);
  }

  private activeCount(started = false): number {
    return activeCount(this.recordings) || activeCount(this.starting, started);
  }

  checkMode(saturate: boolean | number): number {
    if (!this.isTimed) throw new Error('Performance turned off');
    if (saturate && !this.driver?.canAdvance())
      throw new Error('a saturated recording needs a visible view with an active frame loop');
    const running = this.activeCount();
    const count = saturate === true ? (running > 1 ? running : this.automaticCount) : saturate || 1;
    if (count === null)
      throw new Error('no GPU time in the latest window, try a fixed count such as saturate: 8');
    if (running && running !== count) {
      throw new Error(`cannot mix ${running} and ${count} frames per display tick in one view`);
    }
    return count;
  }

  /** Starts a recording at the next frame. Its frames count in the published windows too. */
  record(options: RecordOptions, count: number): Recording {
    const recording = new Recording(options, this.endEarly, count, this.displayIntervalMs);
    recording.jobView = this.jobs?.id;
    this.starting.push(recording);
    if (recording.timesDraws) this.watchDrawTimings();
    return recording;
  }

  private watchDrawTimings(): void {
    if (this.drawSources) return;
    this.watchDraws();
    this.drawSources = new DrawSources();
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    this.stopBlits = timeEachBlit(
      gl,
      (mask, width, height) => {
        const sources = this.timedSources();
        if (sources) this.beginSource(sources.ofBlit(this.current, gl, mask, width, height));
      },
      this.endSource
    );
  }

  private watchDraws(): void {
    this.unhookDraws ??= timeEachDraw(this.renderer, {
      beginDraw: this.beginDraw,
      beginClear: this.beginClear,
      end: this.endDraw,
    });
  }

  private releaseDraws(): void {
    this.stopBlits?.();
    this.stopBlits = undefined;
    this.drawSources = undefined;
    if (this.jobs) return;
    this.unhookDraws?.();
    this.unhookDraws = null;
  }

  private readonly beginDraw = (object: THREE.Object3D, material: THREE.Material): void => {
    this.jobs?.uploads.begin(this.renderer.info.render.calls, object, material);
    const sources = this.timedSources();
    if (sources) this.beginSource(sources.of(this.current, object, material));
  };

  private readonly beginClear = (colour: boolean): void => {
    const sources = this.timedSources();
    if (sources) this.beginSource(sources.ofClear(this.current, this.renderer.getRenderTarget(), colour));
  };

  private timedSources(): DrawSources | undefined {
    return this.isTimingDraws && this.isFrameOpen ? this.drawSources : undefined;
  }

  private beginSource(draw: DrawSource): void {
    countDraw(this.recordings, draw);
    this.gpu?.switchTo({ step: this.current, draw });
  }

  private readonly endDraw = (replayed = false): void => {
    this.jobs?.uploads.end(this.renderer.info.render.calls, replayed);
    this.endSource();
  };

  private readonly endSource = (): void => {
    if (!this.timedSources()) return;
    if (this.drawsOnly) this.gpu?.pause();
    else this.gpu?.switchTo(STEP_SEGMENTS.get(this.current)!);
  };

  /** Slot zero is the published window. Each active recording adds one more slot. */
  private sumsAt(index: number): WindowSums {
    return index === 0 ? this.sums : this.recordings[index - 1]!.sums;
  }

  /** @perFrame */
  private startRecordings(timestamp: number): void {
    if (this.recordings.some(settled)) this.removeSettled();
    let pending = 0;
    for (let i = 0; i < this.starting.length; i++) {
      const recording = this.starting[i]!;
      if (recording.isSettled) continue;
      if (recording.ready(timestamp, this.frameNumber + 1)) {
        this.recordings.push(recording);
        if (this.gpu) this.gpuRecordings.push(recording);
      } else this.starting[pending++] = recording;
    }
    truncate(this.starting, pending);
    this.isTimingDraws = this.recordings.some(timesDraws) || this.starting.some(timesDraws);
    // A stall can reject a recording before its first frame, without calling `finish`.
    if (!this.isTimingDraws) this.releaseDraws();
  }

  /** @notPerFrame only a cancellation or a stall between frames leaves a settled recording here */
  private removeSettled(): void {
    this.recordings = this.recordings.filter((recording) => !recording.isSettled);
  }

  /** @notPerFrame only the last frame of a recording builds its report */
  private finishCompleteRecordings(): void {
    const completed = this.recordings.filter(complete);
    this.recordings = this.recordings.filter((recording) => !recording.isComplete());
    this.finish(completed);
  }

  /** @notPerFrame only a view that stopped drawing ends its recording early */
  private readonly endEarly = (recording: Recording): void => this.finish([recording]);

  device(): RecordedDevice {
    this.gpuName ??= glRendererName(this.renderer.getContext() as WebGL2RenderingContext);
    const device = recordedDevice(this.renderer, this.gpuName);
    if (this.quality) device.quality = { ...this.quality };
    return device;
  }

  private finish(recordings: readonly Recording[]): void {
    const device = this.device();
    const resources = this.resources?.snapshot();
    const programs = this.programs();
    const gpu = this.gpu;
    for (const recording of recordings) {
      if (this.jobs && recording.jobView === this.jobs.id)
        recording.jobs = this.jobs.frameSnapshot(recording.jobEvents);
      const pending = gpu?.pendingSince(recording.firstFrame) ?? 0;
      // A stalled view draws no frame that would collect its late GPU results.
      if (gpu && pending && recording.gpuWaitMs > 0 && !recording.stall) {
        recording.waitForGpu(() => {
          const left = gpu.pendingSince(recording.firstFrame, recording.lastFrame);
          recording.finish(true, device, programs, resources, left);
        });
      } else recording.finish(gpu !== null, device, programs, resources, pending);
    }
    this.isTimingDraws = this.recordings.some(timesDraws) || this.starting.some(timesDraws);
    if (!this.isTimingDraws) this.releaseDraws();
  }

  /** @perFrame */
  private collectRecordings(gpu: GpuTimer<Segment>): void {
    let pending = 0;
    for (let i = 0; i < this.gpuRecordings.length; i++) {
      const recording = this.gpuRecordings[i]!;
      if (recording.isSettled) continue;
      if (recording.isComplete() && !gpu.pendingSince(recording.firstFrame, recording.lastFrame)) {
        recording.gpuReady();
      } else this.gpuRecordings[pending++] = recording;
    }
    truncate(this.gpuRecordings, pending);
  }

  private failRecordings(reason: string): void {
    for (const recording of [
      ...this.starting.splice(0),
      ...this.recordings.splice(0),
      ...this.gpuRecordings.splice(0),
    ]) {
      if (!recording.isSettled) recording.fail(reason);
    }
    this.isTimingDraws = false;
    this.releaseDraws();
  }

  /** Ends the running step's segment and starts `next`'s. */
  private switchTo(next: StepKey): void {
    if (next === this.current) return;
    this.endSegment();
    this.current = next;
    if (!this.drawsOnly) this.gpu?.switchTo(STEP_SEGMENTS.get(next)!);
  }

  /** @perFrame */
  private startDrawCount(): void {
    const prior = this.segmentStartDraws;
    const render = this.renderer.info.render;
    prior.calls = render.calls;
    prior.triangles = render.triangles;
    prior.lines = render.lines;
    prior.points = render.points;
  }

  // Untimed, the steps only switch: `innermostStep` still reads them, and no sum grows.
  /** @perFrame */
  private endSegment(): void {
    if (!this.isTimed) return;
    const time = this.now();
    const cpuMs = time - this.segmentStart;
    this.segmentStart = time;
    const render = this.renderer.info.render;
    const prior = this.segmentStartDraws;
    for (let i = 0; i <= this.recordings.length; i++) {
      const work = this.sumsAt(i).workOf(this.current);
      work.cpuMs += cpuMs;
      work.calls += render.calls - prior.calls;
      work.triangles += render.triangles - prior.triangles;
      work.lines += render.lines - prior.lines;
      work.points += render.points - prior.points;
    }
    this.startDrawCount();
  }

  private addStepTime(step: StepKey, ns: number, frame: number): void {
    for (let i = 0; i <= this.gpuRecordings.length; i++) {
      const recording = i ? this.gpuRecordings[i - 1] : null;
      if (recording && (recording.drawsOnly || !recording.includesFrame(frame))) continue;
      const sums = recording ? recording.sums : this.sums;
      sums.gpuNs += ns;
      add(sums.stepGpuNs, step, ns);
    }
    this.gpuFrameNs += ns;
  }

  private readonly addGpuTime = (
    { step, draw }: Segment,
    ns: number,
    frame: number,
    isWhole: boolean
  ): void => {
    if (isWhole) this.addStepTime(step, ns, frame);
    if (!draw) return;
    addDrawGpuTime(this.gpuRecordings, draw, ns, frame);
    add(this.gpuFrameDrawNs, draw, ns);
  };

  private readonly endGpuFrame = (frame: number): void => {
    for (let i = 0; i < this.gpuRecordings.length; i++) {
      const recording = this.gpuRecordings[i]!;
      if (recording.includesFrame(frame)) recording.addGpuFrame(this.gpuFrameNs, this.gpuFrameDrawNs);
    }
    this.gpuFrameNs = 0;
    this.gpuFrameDrawNs.clear();
  };

  private programs(): number {
    return this.renderer.info.programs?.length ?? 0;
  }

  /** @notPerFrame the live panel publishes twice per second */
  private publishWindow(): void {
    const timings = this.isTimed ? { hasGpuTimer: this.gpu !== null } : null;
    const stats = statsOf(this.sums, this.programs(), timings);
    this.displayIntervalMs = this.sums.intervalMs / this.windowDisplayIntervals;
    this.automaticCount = framesForGpuTime(this.displayIntervalMs, stats.timings?.gpuMs);
    this.windowDisplayIntervals = 0;
    if (this.resources) stats.resources = this.resources.snapshot();
    const jobs = this.jobs;
    if (jobs && this.isTimed) {
      stats.jobs = jobs.frameSnapshot(false);
      // Publish only once the same tick's view report has settled the snapshot.
      queueMicrotask(() => {
        if (this.jobs === jobs && this.isTimed) this.publish(stats);
      });
    } else this.publish(stats);
    this.sums = new WindowSums();
    this.windowStart = this.lastTimestamp;
  }
}

function addTextureUpload(sums: WindowSums, texels: number): void {
  sums.uploads++;
  sums.uploadedTexels += texels;
}

function addUniformBufferUpload(sums: WindowSums, bytes: number): void {
  sums.uniformBufferUploads++;
  sums.uniformBufferBytes += bytes;
}
