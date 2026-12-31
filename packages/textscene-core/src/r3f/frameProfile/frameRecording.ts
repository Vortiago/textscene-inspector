import type * as THREE from 'three';
import type {
  DrawSource,
  DrawStats,
  FrameRecording,
  GpuSpread,
  RecordingStall,
  StepGpuSpread,
  StepKey,
} from './frameStats.js';
import type { RecordedDevice } from './recordedDevice.js';
import type { JobReport } from './jobRecorder.js';
import { ProfileHooks } from './resources/profileHooks.js';
import type { ResourceStats } from './resources/renderResources.js';
import { add, NS_PER_MS, statsOf, WindowSums } from './windowSums.js';
import { spreadOfMs } from './gpuSpread.js';
import { SATURATED_WARMUP_MS } from './saturation.js';
import { GPU_WAIT_MS, MAX_STALL_MS } from './recordingLimits.js';
import { replayHooksOf } from '../../shaders/pipeline/passReplay.js';
import { overlaySeatOf } from '../SpaceAnchoredObject.js';

export interface RecordOptions {
  jobEvents?: boolean;
  /** 120 by default: two seconds at 60 frames a second. */
  frames?: number;
  /** Extra draws can slow the page. True uses the GPU timing, a fixed count repeats the load. */
  saturate?: boolean | number;
  /** Collect delayed results after the last measured frame. A saturated run always does this. */
  waitForGpu?: boolean;
  /** Record when each frame ran on the CPU, excluding warm-up and waits for GPU results. */
  cpuFrames?: boolean;
  /** True times draws, clears and blits. Use 'only' for a run without frame or step GPU times. */
  draws?: boolean | 'only';
  /** A part each frame of the recording draws without, so the frame time shows that part's cost. */
  without?: DrawnPart;
  /** End with the frames recorded so far, marked with `stall`, when the view stops drawing. */
  keepFramesOnStall?: boolean;
}

/** A recording whose view stopped drawing before it had enough frames to keep. */
export class RecordingStalledError extends Error {
  constructor(readonly stall: RecordingStall) {
    super(`expected ${stall.expectedFrames} recorded frames, got ${stall.recordedFrames}: ${stall.reason}`);
  }
}

/** A part of the frame a recording can leave out: `shadows` is the 2D shadow atlas and its sampling. */
export type DrawnPart = 'shadows';

const DRAWN_PARTS: readonly string[] = ['shadows'] satisfies readonly DrawnPart[];

export const isDrawnPart = (part: string): part is DrawnPart => DRAWN_PARTS.includes(part);

const DEFAULT_FRAMES = 120;

/** Fewer frames give no interval to average a frame time over. */
const MIN_FRAMES = 2;

/** A busy tab can miss several ticks even when its view usually draws at display speed. */
const MIN_STALL_MS = 5000;
/** Allow a slow software renderer two missed ticks before declaring a stall. */
const STALL_DISPLAY_INTERVALS = 3;

function stallAfterMs(displayIntervalMs: number): number {
  if (!Number.isFinite(displayIntervalMs)) return MIN_STALL_MS;
  const wait = Math.ceil(STALL_DISPLAY_INTERVALS * displayIntervalMs);
  return Math.min(MAX_STALL_MS, Math.max(MIN_STALL_MS, wait));
}

const SATURATED_WAIT_MS = 2000;

/** The frames and draw sums of one recording, which a profile fills and finishes. */
export class Recording {
  readonly jobEvents: boolean;
  jobView?: number;
  jobs?: JobReport;
  readonly sums = new WindowSums();
  readonly drawGpuNs = new Map<DrawSource, number>();
  readonly drawCalls = new Map<DrawSource, number>();
  /** Each GPU frame's time, and each draw source's time in the frames that drew it, in ns. */
  private readonly frameGpuNs: number[] = [];
  private readonly stepTotals = new Map<StepKey, number[]>();
  private readonly drawFrameGpuNs = new Map<DrawSource, number[]>();
  /** Frames with draw results, including frames that made no draw calls. */
  private drawTimedGpuFrames = 0;
  private readonly stallMs: number;
  private stallTimer: ReturnType<typeof setTimeout>;
  private lastFrameAt = performance.now();
  private onGpuReady: (() => void) | null = null;
  readonly frames: number;
  firstFrame = 0;
  private warmupStart: number | null = null;
  private firstDisplayTime = 0;
  private lastDisplayTime = 0;
  private readonly cpuFrames?: { startMs: number[]; durationMs: number[] };
  warmupFrames = 0;
  /** The profile counts only ticks driven by the display here. */
  displayTicks = 0;
  readonly timesDraws: boolean;
  readonly drawsOnly: boolean;
  readonly gpuWaitMs: number;
  readonly without: DrawnPart | null;
  private readonly keepsFramesOnStall: boolean;
  readonly result: Promise<FrameRecording>;
  /** Written only by `finish` and `fail`: the profile drops a settled recording at the next frame. */
  isSettled = false;
  /** Written only by `stop`, before it ends the recording early. */
  stall: RecordingStall | null = null;
  private resolve!: (recording: FrameRecording) => void;
  private reject!: (error: Error) => void;

  constructor(
    {
      frames = DEFAULT_FRAMES,
      draws = false,
      without,
      waitForGpu = false,
      cpuFrames,
      jobEvents,
      keepFramesOnStall = false,
    }: RecordOptions,
    /** Finishes the recording with what it has: only its profile knows the device to finish it with. */
    private readonly endEarly: (recording: Recording) => void,
    readonly framesPerDisplayFrame = 1,
    displayIntervalMs = 0
  ) {
    if (!Number.isInteger(frames) || frames < MIN_FRAMES) {
      throw new Error(`expected a whole count of ${MIN_FRAMES} frames or more, got ${frames}`);
    }
    if (without !== undefined && !isDrawnPart(without)) {
      throw new Error(
        `expected ${DRAWN_PARTS.map((part) => `'${part}'`).join(' or ')} to draw without, got ${without}`
      );
    }
    this.frames = frames;
    this.jobEvents = !!jobEvents;
    this.timesDraws = !!draws;
    this.drawsOnly = draws === 'only';
    if (cpuFrames) this.cpuFrames = { startMs: [], durationMs: [] };
    this.gpuWaitMs = waitForGpu ? GPU_WAIT_MS : framesPerDisplayFrame > 1 ? SATURATED_WAIT_MS : 0;
    this.without = without ?? null;
    this.keepsFramesOnStall = keepFramesOnStall;
    this.result = new Promise((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
    // The preceding window cannot predict the cost of a query for each draw, clear and blit.
    this.stallMs = this.timesDraws ? MAX_STALL_MS : stallAfterMs(displayIntervalMs);
    this.stallTimer = setTimeout(this.checkStall, this.stallMs);
  }

  /** Called once per display tick. GPU results from the warm-up must stay outside this recording. */
  ready(timestamp: number, frame: number): boolean {
    if (this.framesPerDisplayFrame > 1) {
      this.warmupStart ??= timestamp;
      if (timestamp - this.warmupStart < SATURATED_WARMUP_MS) {
        this.warmupFrames += this.framesPerDisplayFrame;
        this.lastFrameAt = performance.now();
        return false;
      }
    }
    this.firstFrame = frame;
    return true;
  }

  /**
   * Measure elapsed time even if the view's animation clock stops.
   * @perFrame
   */
  markFrame(displayTick: boolean, timestamp: number, startMs: number, cpuMs: number): void {
    if (this.cpuFrames) {
      this.cpuFrames.startMs.push(startMs);
      this.cpuFrames.durationMs.push(cpuMs);
    }
    if (displayTick) {
      if (!this.displayTicks) this.firstDisplayTime = timestamp;
      this.lastDisplayTime = timestamp;
      this.displayTicks++;
    }
    this.lastFrameAt = performance.now();
  }

  // Only a recording longer than the timeout needs a second timer.
  private readonly checkStall = (): void => {
    const left = this.stallMs - (performance.now() - this.lastFrameAt);
    if (left > 0) this.stallTimer = setTimeout(this.checkStall, Math.ceil(left));
    else this.stop(`no frame in ${this.stallMs} ms, so the view stopped drawing`);
  };

  private stop(reason: string): void {
    const stall = { recordedFrames: this.sums.frames, expectedFrames: this.frames, reason };
    if (!this.keepsFramesOnStall || stall.recordedFrames < MIN_FRAMES) {
      this.settle();
      this.reject(new RecordingStalledError(stall));
      return;
    }
    this.stall = stall;
    this.endEarly(this);
  }

  isComplete(): boolean {
    return this.sums.frames >= this.frames;
  }

  get lastFrame(): number {
    return this.firstFrame + this.frames - 1;
  }

  includesFrame(frame: number): boolean {
    return !this.isSettled && frame >= this.firstFrame && frame <= this.lastFrame;
  }

  /** A recording can submit all its frames before the driver returns the first sample. */
  waitForGpu(finish: () => void): void {
    clearTimeout(this.stallTimer);
    this.onGpuReady = finish;
    this.stallTimer = setTimeout(finish, this.gpuWaitMs);
  }

  gpuReady(): void {
    this.onGpuReady?.();
  }

  // All segments of a frame arrive together. Save one running total even if the step ran several times.
  private readonly saveStepTotal = (ns: number, step: StepKey): void => {
    let totals = this.stepTotals.get(step);
    if (!totals) {
      totals = [];
      this.stepTotals.set(step, totals);
    }
    totals[this.sums.gpuFrames] = ns;
  };

  /** Adds one GPU frame after its last segment has arrived. */
  addGpuFrame(frameNs: number, drawNs: ReadonlyMap<DrawSource, number>): void {
    if (!this.drawsOnly) {
      this.sums.stepGpuNs.forEach(this.saveStepTotal);
      this.sums.gpuFrames++;
      this.frameGpuNs.push(frameNs);
    }
    if (!this.timesDraws) return;
    this.drawTimedGpuFrames += 1;
    for (const [source, ns] of drawNs) {
      const frames = this.drawFrameGpuNs.get(source);
      if (frames) frames.push(ns);
      else this.drawFrameGpuNs.set(source, [ns]);
    }
  }

  finish(
    hasGpuTimer: boolean,
    device: RecordedDevice,
    programs: number,
    resources?: ResourceStats,
    gpuPending = 0
  ): void {
    this.settle();
    // Measure between tick starts to include the wait after each complete group of draws.
    if (this.framesPerDisplayFrame > 1 && this.displayTicks > 1) {
      this.sums.intervals = (this.displayTicks - 1) * this.framesPerDisplayFrame;
      this.sums.intervalMs = this.lastDisplayTime - this.firstDisplayTime;
    }
    const stats = statsOf(this.sums, programs, { hasGpuTimer });
    const gpuSamples = this.drawsOnly ? this.drawTimedGpuFrames : this.sums.gpuFrames;
    const gpuSpread = spreadOf(this.frameGpuNs);
    for (const step of stats.timings!.steps) {
      step.gpuSpread = gpuSpread
        ? stepSpread(this.stepTotals.get(step.step), this.frameGpuNs, gpuSpread.highMs)
        : null;
    }
    this.resolve({
      ...stats,
      ...(this.jobs && { jobs: this.jobs }),
      resources,
      timings: {
        ...stats.timings!,
        gpuSamples,
        gpuPending,
        gpuDropped: hasGpuTimer ? this.sums.frames - gpuSamples - gpuPending : 0,
      },
      gpuSpread,
      ...(this.cpuFrames && { cpuFrames: this.cpuFrames }),
      frames: this.sums.frames,
      lastFrameAt: this.lastFrameAt,
      mode: this.framesPerDisplayFrame > 1 ? 'saturated' : 'display',
      framesPerDisplayFrame: this.framesPerDisplayFrame,
      warmupFrames: this.warmupFrames,
      warmupMs: this.framesPerDisplayFrame > 1 ? SATURATED_WARMUP_MS : 0,
      displayTicks: this.displayTicks,
      device,
      ...(this.drawsOnly && { drawsOnly: true as const }),
      ...(this.timesDraws && { blitsRecorded: true as const, draws: this.drawStats() }),
      ...(this.stall && { stall: this.stall }),
    });
  }

  fail(reason: string): void {
    this.settle();
    this.reject(new Error(`expected ${this.frames} recorded frames, got ${this.sums.frames}: ${reason}`));
  }

  private settle(): void {
    clearTimeout(this.stallTimer);
    this.onGpuReady = null;
    this.isSettled = true;
  }

  private drawStats(): DrawStats[] {
    const draws = [...this.drawCalls].map(([source, calls]) => ({
      ...source,
      gpuMs: this.drawGpuMsPerFrame(this.drawGpuNs.get(source)),
      gpuSpread: spreadOf(this.drawFrameGpuNs.get(source) ?? []),
      callsPerFrame: calls / this.sums.frames,
    }));
    return draws.sort((a, b) => (b.gpuMs ?? 0) - (a.gpuMs ?? 0));
  }

  private drawGpuMsPerFrame(ns: number | undefined): number | null {
    return ns !== undefined && this.drawTimedGpuFrames > 0 ? ns / NS_PER_MS / this.drawTimedGpuFrames : null;
  }
}

/** The spread of `ns` in ms, or null for no frames. */
function spreadOf(ns: readonly number[]): GpuSpread | null {
  return spreadOfMs(ns.map((value) => value / NS_PER_MS));
}

// A step's own slowest frames can differ from the frames that cost the most overall.
function stepSpread(
  totals: readonly number[] | undefined,
  frames: readonly number[],
  highMs: number
): StepGpuSpread {
  let prior = 0;
  let slowNs = 0;
  let count = 0;
  const times = frames.map((ns, index) => {
    const total = totals?.[index] ?? 0;
    const elapsed = total - prior;
    prior = total;
    if (ns / NS_PER_MS >= highMs) {
      slowNs += elapsed;
      count++;
    }
    return elapsed / NS_PER_MS;
  });
  return { ...spreadOfMs(times)!, slowFrameMeanMs: slowNs / NS_PER_MS / count };
}

/** The name of a cleared target whose texture has none, such as an omni light's cube. */
const UNNAMED_TARGET = 'unnamed target';

/** One draw source per step, object and material, so a recording's sums key on identity. */
export class DrawSources {
  private readonly draws = new Map<string, DrawSource>();
  // Its own map, so a node named `Clear` never shares a clear's source.
  private readonly clears = new Map<string, DrawSource>();
  private readonly blits = new Map<string, DrawSource>();

  ofBlit(step: StepKey, gl: WebGL2RenderingContext, mask: number, width: number, height: number): DrawSource {
    const key = `${step} ${mask} ${width} ${height}`;
    const held = this.blits.get(key);
    if (held) return held;
    const colour = Boolean(mask & gl.COLOR_BUFFER_BIT);
    const depth = Boolean(mask & gl.DEPTH_BUFFER_BIT);
    const stencil = Boolean(mask & gl.STENCIL_BUFFER_BIT);
    const buffers = [colour && 'colour', depth && 'depth', stencil && 'stencil'].filter(Boolean).join(' + ');
    const material = `${buffers || 'none'} ${width}×${height}`;
    const source = { step, object: 'Blit', material, blit: { width, height, colour, depth, stencil } };
    this.blits.set(key, source);
    return source;
  }

  of(step: StepKey, object: THREE.Object3D, material: THREE.Material): DrawSource {
    return sourceFor(this.draws, step, nameOf(object), material.name || material.type);
  }

  /** A depth-only clear uses the depth texture's name if it has one. */
  ofClear(step: StepKey, target: THREE.WebGLRenderTarget | null, colour = true): DrawSource {
    if (!target) return sourceFor(this.clears, step, 'Clear', 'canvas');
    const name = (!colour && target.depthTexture?.name) || target.texture?.name;
    return sourceFor(this.clears, step, 'Clear', name || UNNAMED_TARGET);
  }
}

function sourceFor(
  sources: Map<string, DrawSource>,
  step: StepKey,
  object: string,
  material: string
): DrawSource {
  const key = `${step}\n${object}\n${material}`;
  let source = sources.get(key);
  if (!source) {
    source = { step, object, material };
    sources.set(key, source);
  }
  return source;
}

/** Adds one call from `source` to each recording that times draws. */
export function countDraw(recordings: readonly Recording[], source: DrawSource): void {
  for (const recording of recordings) if (recording.timesDraws) add(recording.drawCalls, source, 1);
}

/** Adds a draw's GPU time to each recording that times draws. */
export function addDrawGpuTime(
  recordings: readonly Recording[],
  source: DrawSource,
  ns: number,
  frame: number
): void {
  for (const recording of recordings)
    if (recording.timesDraws && recording.includesFrame(frame)) add(recording.drawGpuNs, source, ns);
}

/** Three resolves multisampled targets through WebGL, outside the renderer's draws and clears. */
export function timeEachBlit(
  gl: WebGL2RenderingContext,
  begin: (mask: number, width: number, height: number) => void,
  end: () => void
): () => void {
  const hooks = new ProfileHooks();
  const blit = gl.blitFramebuffer;
  hooks.wrap(
    gl,
    'blitFramebuffer',
    function (this: WebGL2RenderingContext, x0, y0, x1, y1, left, bottom, right, top, mask, filter) {
      begin(mask, Math.abs(right - left), Math.abs(top - bottom));
      try {
        blit.call(this, x0, y0, x1, y1, left, bottom, right, top, mask, filter);
      } finally {
        end();
      }
    }
  );
  return () => hooks.stop();
}

/** What `timeEachDraw` calls around each draw and each clear. */
export interface DrawBrackets {
  beginDraw: (object: THREE.Object3D, material: THREE.Material) => void;
  beginClear: (colour: boolean) => void;
  end: (replayed?: boolean) => void;
}

/** Brackets each draw at `renderBufferDirect` (r187 `WebGLRenderer.js:2182`), each replay and each clear. */
export function timeEachDraw(renderer: THREE.WebGLRenderer, brackets: DrawBrackets): () => void {
  let active: DrawBrackets | null = brackets;
  const draw = renderer.renderBufferDirect;
  const clear = renderer.clear;
  const timedDraw: typeof draw = (camera, scene, geometry, material, object, group) => {
    // A skipped shadow caster empties its range, and a hook under this one passes over it.
    const hooks = active;
    if (!hooks || geometry.drawRange.count === 0)
      return draw.call(renderer, camera, scene, geometry, material, object, group);
    hooks.beginDraw(object, material);
    try {
      draw.call(renderer, camera, scene, geometry, material, object, group);
    } finally {
      hooks.end();
    }
  };
  const timedClear: typeof clear = (color, depth, stencil) => {
    const hooks = active;
    hooks?.beginClear(color !== false);
    try {
      clear.call(renderer, color, depth, stencil);
    } finally {
      hooks?.end();
    }
  };
  renderer.renderBufferDirect = timedDraw;
  renderer.clear = timedClear;
  const replays = replayHooksOf(renderer);
  const replayBrackets = replays.brackets;
  const replay: NonNullable<typeof replays.brackets> = {
    beginDraw: (object, material) => active?.beginDraw(object, material),
    end: () => active?.end(true),
  };
  replays.brackets = replay;
  return () => {
    if (replays.brackets === replay) replays.brackets = replayBrackets;
    // A wrapper installed above this one can still call it after another recording starts.
    active = null;
    if (renderer.renderBufferDirect === timedDraw) renderer.renderBufferDirect = draw;
    if (renderer.clear === timedClear) renderer.clear = clear;
  };
}

function nameOf(object: THREE.Object3D): string {
  for (let named: THREE.Object3D | null = object; named; named = overlaySeatOf(named) ?? named.parent) {
    if (named.name) return named.name;
  }
  return object.type;
}
