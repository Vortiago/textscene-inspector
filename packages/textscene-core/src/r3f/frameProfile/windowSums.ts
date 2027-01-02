import {
  RENDER_STEPS,
  type FrameStats,
  type FrameTimings,
  type StepKey,
  type StepStats,
} from './frameStats.js';

const STEP_KEYS: readonly StepKey[] = [...RENDER_STEPS, 'Other'];

export const NS_PER_MS = 1e6;

/** One entry per active step per window, shared by all its timed segments. */
class StepWork {
  runs = 0;
  cpuMs = 0;
  calls = 0;
  triangles = 0;
  lines = 0;
  points = 0;
}

/** One run's sums: a published window's, reset each time it publishes, or a recording's. */
export class WindowSums {
  frames = 0;
  intervals = 0;
  intervalMs = 0;
  cpuMs = 0;
  drawCalls = 0;
  objects = 0;
  primitives = 0;
  uploads = 0;
  uploadedTexels = 0;
  uniformBufferUploads = 0;
  uniformBufferBytes = 0;
  sceneRenders = 0;
  shadowDrawCalls = 0;
  shadowObjects = 0;
  shadowRecordUploads = 0;
  shadowRecordBytes = 0;
  positionalShadowUpdates = 0;
  positionalShadowReuses = 0;
  tightShadowUpdates = 0;
  depthOnlyShadowPasses = 0;
  colourShadowPasses = 0;
  spatialSceneReads = 0;
  spatialBlockPacks = 0;
  worldTransforms = 0;
  boundsUpdates = 0;
  boundsTested = 0;
  boundsInView = 0;
  particleSteps = 0;
  particleReadbacks = 0;
  readonly stepWork = new Map<StepKey, StepWork>();
  gpuFrames = 0;
  gpuNs = 0;
  readonly stepGpuNs = new Map<StepKey, number>();

  /** @perFrame */
  workOf(step: StepKey): StepWork {
    let work = this.stepWork.get(step);
    if (!work) {
      work = new StepWork();
      this.stepWork.set(step, work);
    }
    return work;
  }

  /** A GPU time per frame from `ns`, or null while no frame's GPU result has arrived in the run. */
  gpuMsPerFrame(ns: number): number | null {
    return this.gpuFrames > 0 ? ns / NS_PER_MS / this.gpuFrames : null;
  }
}

/** The per-frame means of `sums`, with the timings when they ran over its frames. */
export function statsOf(
  sums: WindowSums,
  programs: number,
  timings: { hasGpuTimer: boolean } | null
): FrameStats {
  const { frames, intervals, intervalMs, cpuMs, drawCalls, objects, primitives } = sums;
  const frameMs = intervalMs / intervals;
  return {
    fps: 1000 / frameMs,
    frameMs,
    cpuMs: cpuMs / frames,
    drawCallsPerFrame: drawCalls / frames,
    objectsPerFrame: objects / frames,
    primitivesPerFrame: primitives / frames,
    programs,
    ...(timings && { timings: timingsOf(sums, timings.hasGpuTimer, frameMs) }),
  };
}

function timingsOf(sums: WindowSums, hasGpuTimer: boolean, frameMs: number): FrameTimings {
  const { frames, gpuNs, uploads, sceneRenders, stepWork, stepGpuNs } = sums;
  const steps: StepStats[] = [];
  for (const step of STEP_KEYS) {
    const work = stepWork.get(step);
    const runs = step === 'Other' ? frames : (work?.runs ?? 0);
    // A GPU result arrives frames late, so a step that did not run keeps its row: rows sum to the GPU time.
    if (runs === 0 && !stepGpuNs.has(step)) continue;
    steps.push({
      step,
      cpuMs: (work?.cpuMs ?? 0) / frames,
      gpuMs: sums.gpuMsPerFrame(stepGpuNs.get(step) ?? 0),
      runsPerFrame: runs / frames,
      drawCallsPerFrame: (work?.calls ?? 0) / frames,
      trianglesPerFrame: (work?.triangles ?? 0) / frames,
      linesPerFrame: (work?.lines ?? 0) / frames,
      pointsPerFrame: (work?.points ?? 0) / frames,
    });
  }
  const gpuMs = sums.gpuMsPerFrame(gpuNs);
  return {
    gpuMs,
    gpuBusyShare: gpuMs !== null && frameMs > 0 && Number.isFinite(frameMs) ? gpuMs / frameMs : null,
    gpuSamples: sums.gpuFrames,
    hasGpuTimer,
    uploadsPerFrame: uploads / frames,
    uploadedTexelsPerFrame: sums.uploadedTexels / frames,
    uniformBufferUploadsPerFrame: sums.uniformBufferUploads / frames,
    uniformBufferBytesPerFrame: sums.uniformBufferBytes / frames,
    sceneRendersPerFrame: sceneRenders / frames,
    shadowDrawCallsPerFrame: sums.shadowDrawCalls / frames,
    shadowObjectsPerFrame: sums.shadowObjects / frames,
    shadowRecordUploadsPerFrame: sums.shadowRecordUploads / frames,
    shadowRecordBytesPerFrame: sums.shadowRecordBytes / frames,
    positionalShadowUpdatesPerFrame: sums.positionalShadowUpdates / frames,
    positionalShadowReusesPerFrame: sums.positionalShadowReuses / frames,
    tightShadowUpdatesPerFrame: sums.tightShadowUpdates / frames,
    depthOnlyShadowPassesPerFrame: sums.depthOnlyShadowPasses / frames,
    colourShadowPassesPerFrame: sums.colourShadowPasses / frames,
    spatialSceneReadsPerFrame: sums.spatialSceneReads / frames,
    spatialBlockPacksPerFrame: sums.spatialBlockPacks / frames,
    worldTransformsPerFrame: sums.worldTransforms / frames,
    boundsUpdatesPerFrame: sums.boundsUpdates / frames,
    boundsTestedPerFrame: sums.boundsTested / frames,
    boundsInViewPerFrame: sums.boundsInView / frames,
    particleStepsPerFrame: sums.particleSteps / frames,
    particleReadbacksPerFrame: sums.particleReadbacks / frames,
    steps,
  };
}

/** @perFrame */
export function add<K>(sums: Map<K, number>, key: K, amount: number): void {
  sums.set(key, (sums.get(key) ?? 0) + amount);
}
