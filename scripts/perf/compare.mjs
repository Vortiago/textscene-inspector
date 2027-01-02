import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { batchTimes } from './batchTimes.mjs';
import { checkedCpuFrames } from './frameCpu.mjs';
import { uploadBytes } from './uploadBytes.mjs';
import { blitWork } from './workCounts.mjs';
import { compareJobProfiles, webEditMetrics } from './compareJobs.mjs';
import { LONG_TASK_LIMIT_MS, longTasksAfterFirstReply } from '../e2e/textureWorkProbe.mjs';

function timings(measure, samples, label) {
  const { ms, collections, allocations, replacedClusterBytes } = measure;
  if (!Array.isArray(ms) || ms.length !== samples || ms.some((t) => !Number.isFinite(t) || t < 0))
    throw new Error(`Invalid or missing samples for ${label}`);
  const { medianMs, p90Ms, maxMs, totalMs } = batchTimes(ms);
  const metrics = { medianMs, p90Ms, maxMs, totalMs };
  if (replacedClusterBytes !== undefined) {
    if (!isCount(replacedClusterBytes)) throw new Error(`Invalid cluster allocation count for ${label}`);
    metrics.replacedClusterBytes = replacedClusterBytes;
  }
  const { activeClusterBytes, heldFrameRowsBytes, frameRowWrites, clusterMasksSha256 } = measure;
  if (
    [activeClusterBytes, heldFrameRowsBytes, frameRowWrites, clusterMasksSha256].some((n) => n !== undefined)
  ) {
    if (
      !isCount(activeClusterBytes) ||
      !activeClusterBytes ||
      !isCount(heldFrameRowsBytes) ||
      heldFrameRowsBytes < activeClusterBytes ||
      !isCount(frameRowWrites) ||
      (clusterMasksSha256 === undefined
        ? !measure.clusterSha256 || !measure.finalRowsSha256
        : !/^[\da-f]{64}$/.test(clusterMasksSha256))
    )
      throw new Error(`Invalid cluster storage or digest for ${label}`);
    Object.assign(metrics, { activeClusterBytes, heldFrameRowsBytes, frameRowWrites });
  }
  if (allocations !== undefined) {
    if (!Number.isFinite(allocations?.bytesPerBatch) || allocations.bytesPerBatch < 0)
      throw new Error(`Invalid allocation count for ${label}`);
    metrics.bytesPerBatch = allocations.bytesPerBatch;
  }
  if (collections !== undefined) {
    if (!Array.isArray(collections) || collections.length !== samples || !collections.every(Array.isArray))
      throw new Error(`Missing GC samples for ${label}`);
    const pauses = collections.flat().map((entry) => entry?.ms);
    if (pauses.some((t) => !Number.isFinite(t) || t < 0)) throw new Error(`Invalid GC time for ${label}`);
    metrics.gcTotalMs = pauses.reduce((total, t) => total + t, 0);
    metrics.gcLongestMs = pauses.reduce((max, t) => Math.max(max, t), 0);
  }
  return metrics;
}

function cases({ results, times, programs, samples }) {
  if (times) {
    if (
      !Array.isArray(programs) ||
      programs.length !== samples ||
      !programs.every((program) => program?.sha256)
    )
      throw new Error('Missing template output');
    return Object.entries(times).map(([label, measure]) => ({ label, output: programs, measure }));
  }
  if (!Array.isArray(results)) throw new Error('Expected CPU results');
  return results.map((measure) => {
    const {
      name,
      phase,
      kind,
      distinct,
      defaultsSha256,
      checksum,
      finalRowsSha256,
      clusterSha256,
      clusterMasksSha256,
      packedSha256,
      cameraSha256,
      casterSha256,
    } = measure;
    if (name && Number.isSafeInteger(checksum))
      return {
        label: name,
        output: {
          checksum,
          finalRowsSha256,
          clusterSha256,
          clusterMasksSha256,
          packedSha256,
          cameraSha256,
          casterSha256,
        },
        measure,
      };
    if (!phase || !kind || typeof distinct !== 'boolean' || !defaultsSha256)
      throw new Error('Expected a shader edit digest or light checksum');
    const label = `${phase} ${kind} (${distinct ? 'distinct' : 'shared'})`;
    return { label, output: defaultsSha256, measure };
  });
}

function run(report) {
  const setup = { ...report };
  for (const field of ['root', 'results', 'times', 'programs']) delete setup[field];
  const { node, cpu, samples, warmup } = setup;
  if (
    !node ||
    !cpu ||
    !Number.isSafeInteger(samples) ||
    samples < 1 ||
    !Number.isSafeInteger(warmup) ||
    warmup < 0
  )
    throw new Error('Expected CPU reports from perf:lights, perf:shaders, perf:canvas or perf:templates');
  const rows = new Map();
  for (const { label, output, measure } of cases(report)) {
    if (rows.has(label)) throw new Error(`Duplicate case ${label}`);
    rows.set(label, { output, metrics: timings(measure, samples, label) });
  }
  if (!rows.size) throw new Error('No measurements');
  return { setup, rows };
}

function isCount(n) {
  return Number.isSafeInteger(n) && n >= 0;
}

function positive(value) {
  return isCount(value) && value > 0;
}

function hasViewSize(size) {
  return isCount(size?.width) && isCount(size.height) && size.width > 0 && size.height > 0;
}

function requirePreview({ fixture, browser, device, viewport, canvas }, sha256, problem) {
  if (
    typeof fixture !== 'string' ||
    !fixture ||
    typeof browser !== 'string' ||
    !browser ||
    typeof device?.renderer !== 'string' ||
    !device.renderer ||
    !hasViewSize(viewport) ||
    !hasViewSize(canvas) ||
    typeof sha256 !== 'string' ||
    !/^[\da-f]{64}$/.test(sha256)
  )
    throw problem('expected a fixture, browser, device, viewport, canvas and opening PNG hash');
}

// A disk image can have no worker. Compare the worker window only when every recording has one.
function compareReplyWindows(reports, runs) {
  const windows = reports.map(({ textureWork, uploads }, i) => {
    const { replyTimes, statusAttached, statusDetached } = textureWork;
    if ([replyTimes, statusAttached, statusDetached].every((times) => times === undefined)) return null;
    for (const times of [replyTimes, statusAttached, statusDetached]) {
      if (!Array.isArray(times) || times.some((t) => !Number.isFinite(t) || t < 0))
        throw new Error(`Invalid texture upload report ${i + 1}: invalid worker timestamps`);
    }
    const tasks = longTasksAfterFirstReply(textureWork, LONG_TASK_LIMIT_MS);
    if (!tasks) return null;
    const firstReply = Math.min(...replyTimes);
    const detached = Math.max(...statusDetached);
    const afterReplyMs = detached - firstReply;
    if (afterReplyMs < 0) return null;
    // Binding a different sampler at the first draw can upload the same image after the status clears.
    let afterStatusBytes = 0;
    let lastUploadAfterReplyMs = 0;
    let longestTaskAfterStatusMs = 0;
    for (const { atMs, ms, bytes } of uploads) {
      if (atMs >= detached) afterStatusBytes += bytes;
      lastUploadAfterReplyMs = Math.max(lastUploadAfterReplyMs, atMs + ms - firstReply);
    }
    for (const { startTime, duration } of textureWork.longTasks) {
      if (startTime >= detached && duration > LONG_TASK_LIMIT_MS)
        longestTaskAfterStatusMs = Math.max(longestTaskAfterStatusMs, duration);
    }
    return {
      afterReplyMs,
      longTasksAfterReply: tasks.length,
      longestTaskAfterReplyMs: Math.max(0, ...tasks.map((task) => task.duration)),
      afterStatusBytes,
      lastUploadAfterReplyMs,
      longestTaskAfterStatusMs,
    };
  });
  if (windows.includes(null)) return;
  // Older probes timed only 2D noise. Different job sets can start the clock on different replies.
  const kinds = reports.map(({ textureWork }) => Object.keys(textureWork.jobs ?? {}).sort());
  if (!kinds.every((names) => isDeepStrictEqual(names, kinds[0]))) return;
  runs.forEach((run, i) => Object.assign(run.rows.get(run.setup.fixture).metrics, windows[i]));
}

function uploadRun(report, index) {
  const { uploads, textureWork, knownBytes, largestBytes, unknownCalls, sha256, profile, ...setup } =
    report ?? {};
  const problem = (reason) => new Error(`Invalid texture upload report ${index + 1}: ${reason}`);
  requirePreview(setup, sha256, problem);
  const timed = (n) => Number.isFinite(n) && n >= 0;
  if (
    !Array.isArray(uploads) ||
    (!uploads.length && !profile) ||
    uploads.some((call) => !isCount(call?.bytes) || !timed(call.ms) || !timed(call.atMs))
  )
    throw problem('expected timed calls with known byte counts');
  const bytes = uploadBytes(uploads);
  if (
    !isCount(knownBytes) ||
    knownBytes !== bytes.knownBytes ||
    largestBytes !== bytes.largestBytes ||
    unknownCalls !== 0
  )
    throw problem('byte totals do not match the individual transfers');
  const tasks = textureWork?.longTasks;
  if (!Array.isArray(tasks) || tasks.some((task) => !timed(task?.duration) || !timed(task.startTime)))
    throw problem('missing or invalid long task records');
  const metrics = {
    calls: uploads.length,
    knownBytes,
    largestBytes,
    callTimeMs: 0,
    longestCallMs: 0,
    longTasks: tasks.length,
    longTaskTimeMs: 0,
    longestTaskMs: 0,
  };
  for (const { ms } of uploads) {
    metrics.callTimeMs += ms;
    metrics.longestCallMs = Math.max(metrics.longestCallMs, ms);
  }
  for (const { duration } of tasks) {
    metrics.longTaskTimeMs += duration;
    metrics.longestTaskMs = Math.max(metrics.longestTaskMs, duration);
  }
  const rows = new Map([[setup.fixture, { output: sha256, metrics }]]);
  return { setup, sha256, rows };
}

function frameAllocationRun(report, index) {
  const { frames, boundaryFrames, samples, bytes, bytesPerFrame, sites, sha256, ...setup } = report ?? {};
  const { requestedFrames, warmup, samplingIntervalBytes } = setup;
  const problem = (reason) => new Error(`Invalid frame allocation report ${index + 1}: ${reason}`);
  requirePreview(setup, sha256, problem);
  if (
    !isCount(warmup) ||
    !isCount(requestedFrames) ||
    !requestedFrames ||
    !isCount(samplingIntervalBytes) ||
    !samplingIntervalBytes
  )
    throw problem('expected warmup, requested frames and sampling interval');
  if (!isCount(frames) || frames < requestedFrames || !isCount(boundaryFrames) || !isCount(samples))
    throw problem('expected all requested frames, a boundary count and a sample count');
  if (!isCount(bytes) || bytesPerFrame !== bytes / frames || !Array.isArray(sites))
    throw problem('expected total bytes, bytes per recorded frame and allocation sites');

  // A small source change can move every line below it. Report both builds at file granularity.
  const byFile = new Map();
  let total = 0;
  for (const site of sites) {
    if (
      typeof site?.source !== 'string' ||
      !site.source ||
      !isCount(site.bytes) ||
      site.bytesPerFrame !== site.bytes / frames
    )
      throw problem('expected a source and matching byte counts for each allocation site');
    const file = site.source.replace(/:\d+(?::\d+)?$/, '');
    byFile.set(file, (byFile.get(file) ?? 0) + site.bytes);
    total += site.bytes;
  }
  if (total !== bytes) throw problem(`expected ${bytes} bytes across sites, got ${total}`);
  return { setup, sha256, byFile, bytesPerFrame, coverage: { frames, boundaryFrames, samples } };
}

function allocationRuns(reports) {
  const runs = reports.map(frameAllocationRun);
  const files = new Set(runs.flatMap(({ byFile }) => [...byFile.keys()]));
  return runs.map(({ setup, sha256, bytesPerFrame, byFile, coverage }) => {
    const rows = new Map([[setup.fixture, { output: sha256, metrics: { bytesPerFrame } }]]);
    for (const file of files) {
      const sampled = byFile.get(file) ?? 0;
      rows.set(`Source ${file}`, { output: sha256, metrics: { bytesPerFrame: sampled / coverage.frames } });
    }
    return { setup, rows, coverage, sha256 };
  });
}

function frameCpuMetrics({ cpuProfile, cpuMs, frames }, problem, setup, coverage) {
  const { frames: ranges, window, intervalUs } = cpuProfile ?? {};
  if (
    !isCount(intervalUs) ||
    !intervalUs ||
    !Array.isArray(ranges) ||
    ranges.length !== frames ||
    !Number.isFinite(window?.startTime) ||
    !Number.isFinite(window?.endTime)
  )
    throw problem('expected CPU sampling interval, clock and every frame');
  let end = window.startTime;
  let samples = 0;
  let sampled = 0;
  for (const { startTime, duration, cpu } of ranges) {
    if (
      !Number.isFinite(startTime) ||
      startTime < end ||
      !Number.isFinite(duration) ||
      duration < 0 ||
      startTime + duration > window.endTime
    )
      throw problem('overlapping CPU frames or incomplete profiler coverage');
    if (
      !isCount(cpu?.samples) ||
      !Array.isArray(cpu.sites) ||
      cpu.sites.some(
        (s) => !isCount(s.self) || !isCount(s.total) || s.self > s.total || s.total > cpu.samples
      ) ||
      cpu.sites.reduce((sum, site) => sum + site.self, 0) !== cpu.samples
    )
      throw problem('inconsistent CPU samples');
    end = startTime + duration;
    samples += cpu.samples;
    if (cpu.samples) sampled++;
  }
  const { medianMs, p90Ms, maxMs, totalMs } = batchTimes(ranges.map((r) => r.duration));
  if (totalMs / frames !== cpuMs) throw problem('CPU durations differ from the measured mean');
  setup.cpuIntervalUs = intervalUs;
  coverage.cpuSamples = samples;
  coverage.sampledFrames = sampled;
  return { cpuMs, medianMs, p90Ms, maxMs };
}

function comparableDevice(device) {
  const url = new URL(device.url);
  url.port = '';
  return { ...device, url: url.href };
}

// A recording can omit shader counters. Compare each counter that all recordings include.
function addShaderCounts(metrics, timings, reports, timingOf) {
  for (const key of [
    'spatialSceneReadsPerFrame',
    'spatialBlockPacksPerFrame',
    'shadowObjectsPerFrame',
    'shadowDrawCallsPerFrame',
    'shadowRecordUploadsPerFrame',
    'shadowRecordBytesPerFrame',
  ]) {
    if (reports.every((run) => timingOf(run)?.[key] !== undefined)) metrics[key] = timings[key];
  }
}

function sceneWork(timings) {
  const { worldTransformsPerFrame, boundsUpdatesPerFrame, boundsTestedPerFrame, boundsInViewPerFrame } =
    timings;
  return { worldTransformsPerFrame, boundsUpdatesPerFrame, boundsTestedPerFrame, boundsInViewPerFrame };
}

function rowWriter(rows, problem, output) {
  return (label, metrics, target = rows) => {
    if (target.has(label)) throw problem(`repeated row ${label}`);
    if (Object.values(metrics).some((value) => !Number.isFinite(value) || value < 0))
      throw problem(`missing or negative measurement for ${label}`);
    target.set(label, { output, metrics });
  };
}

function gpuPercentiles(spread, problem, label) {
  const { lowMs, medianMs, highMs } = spread ?? {};
  if (
    ![lowMs, medianMs, highMs].every((n) => Number.isFinite(n) && n >= 0) ||
    lowMs > medianMs ||
    medianMs > highMs
  )
    throw problem(`missing or inconsistent GPU spread for ${label}`);
  return { lowMs, medianMs, highMs };
}

function addTimingSteps({ steps, gpuMs }, problem, add) {
  if (!Array.isArray(steps) || !steps.length) throw problem('expected timing steps');
  const geometry = ['trianglesPerFrame', 'linesPerFrame', 'pointsPerFrame'];
  const recordedGeometry = steps.some((s) => geometry.some((key) => s?.[key] !== undefined));
  const recordedSpreads = gpuMs !== null && steps.some((s) => s?.gpuSpread !== undefined);
  for (const s of steps) {
    if (typeof s?.step !== 'string' || !s.step.trim()) throw problem('unnamed step');
    const step = {};
    if (gpuMs !== null) step.gpuMs = s.gpuMs;
    else if (s.gpuMs != null || s.gpuSpread != null) throw problem('timed step without GPU frame time');
    else if (s.cpuMs === undefined) throw problem(`missing CPU time for step ${s.step}`);
    step.drawCallsPerFrame = s.drawCallsPerFrame;
    if (recordedGeometry) for (const key of geometry) step[key] = s[key];
    if (recordedSpreads) {
      Object.assign(step, gpuPercentiles(s.gpuSpread, problem, s.step));
      step.slowFrameMeanMs = s.gpuSpread.slowFrameMeanMs;
    }
    if (s.cpuMs !== undefined) step.cpuMs = s.cpuMs;
    add(`Step ${s.step}`, step);
  }
}

function hostCoverage(host, problem) {
  const { processors, available, wallMs, busyPercent, pressurePercent } = host ?? {};
  const percent = (n) => Number.isFinite(n) && n >= 0 && n <= 100;
  if (
    !positive(processors) ||
    !positive(available) ||
    !Number.isFinite(wallMs) ||
    wallMs <= 0 ||
    !percent(busyPercent) ||
    (pressurePercent !== undefined && !percent(pressurePercent))
  )
    throw problem('invalid host CPU activity');
  const activity = { processors, available, hostWallMs: wallMs, hostBusyPercent: busyPercent };
  if (pressurePercent !== undefined) activity.hostPressurePercent = pressurePercent;
  return activity;
}

// Any recording can lack host data. Compare the processor counts where both are known.
function liveHostCoverage(runs) {
  let first;
  return runs.map(({ coverage }, index) => {
    if (!coverage) return null;
    if (coverage.processors === undefined) return coverage;
    first ??= coverage;
    if (first.processors !== coverage.processors || first.available !== coverage.available)
      throw new Error(`Report ${index + 1} used a different environment or workload (host)`);
    return coverage;
  });
}

function recordedBlits(view) {
  // A blit row proves coverage even in a report that predates the flag.
  return Array.isArray(view?.draws) && (view.blitsRecorded === true || view.draws.some((row) => row?.blit));
}

function blitsInWindow(frame, drawView, invalid) {
  if (
    drawView?.stall ||
    drawView?.frames !== frame.frames ||
    !Array.isArray(drawView.draws) ||
    drawView.mode !== frame.mode ||
    !isDeepStrictEqual(drawView.device, frame.device)
  )
    throw invalid('mismatched draw recording');
  return blitWork(drawView.draws, invalid);
}

function frameIntervals(view) {
  const { startMs, durationMs } = checkedCpuFrames(view);
  if (startMs.length < 2) throw new Error('Expected at least two CPU frames to compare intervals');
  const intervals = startMs.slice(1).map((start, i) => start - startMs[i]);
  const interval = batchTimes(intervals);
  const gap = batchTimes(intervals.map((ms, i) => ms - durationMs[i]));
  return {
    frameIntervalMedianMs: interval.medianMs,
    frameIntervalP90Ms: interval.p90Ms,
    cpuGapMedianMs: gap.medianMs,
    cpuGapP90Ms: gap.p90Ms,
  };
}

// An animation has no fixed image. Match each view's settings and check the pictures in ref:diff.
function liveFrameRun(report, index, reports, { steps }) {
  const { fixture, browser, frames, warmup, inGame, playShaders, renderThread, views, from, gesture } =
    report ?? {};
  const invalid = (reason = '') =>
    new Error(`Invalid live frame recording ${index + 1}${reason && ': ' + reason}`);
  if (
    !fixture ||
    (from !== undefined && (typeof from !== 'string' || !from.trim() || from === fixture)) ||
    (gesture !== undefined && (inGame || typeof gesture?.name !== 'string' || !gesture.name.trim())) ||
    !browser ||
    !isCount(frames) ||
    !frames ||
    !isCount(warmup) ||
    typeof inGame !== 'boolean' ||
    typeof playShaders !== 'boolean' ||
    !Array.isArray(views) ||
    !views.length
  )
    throw invalid();
  const rows = new Map();
  const add = rowWriter(rows, invalid);
  const withDraws = steps && report.drawViews !== undefined;
  if (withDraws && (!Array.isArray(report.drawViews) || report.drawViews.length !== views.length))
    throw invalid('incomplete draw recording');
  let coverage = report.host === undefined ? undefined : hostCoverage(report.host, invalid);
  const devices = views.map((view, i) => {
    const { device, timings, fps, frameMs, cpuMs, drawCallsPerFrame } = view ?? {};
    if (
      view?.stall ||
      view?.frames !== frames ||
      !device?.gpu ||
      !hasViewSize(device.canvas) ||
      !URL.canParse(device.url) ||
      !timings
    )
      throw invalid();
    const { gpuMs, particleStepsPerFrame, particleReadbacksPerFrame } = timings;
    const metrics = {
      fps,
      frameMs,
      cpuMs,
      drawCallsPerFrame,
      particleStepsPerFrame,
      particleReadbacksPerFrame,
    };
    // Recordings from before the map counters still compare on the work they measured.
    if (reports.every((run) => run?.views?.[0]?.timings?.positionalShadowUpdatesPerFrame !== undefined)) {
      const { positionalShadowUpdatesPerFrame, positionalShadowReusesPerFrame, tightShadowUpdatesPerFrame } =
        timings;
      Object.assign(metrics, {
        positionalShadowUpdatesPerFrame,
        positionalShadowReusesPerFrame,
        tightShadowUpdatesPerFrame,
      });
    }
    if (reports.every((run) => run?.views?.[0]?.timings?.depthOnlyShadowPassesPerFrame !== undefined)) {
      const { depthOnlyShadowPassesPerFrame, colourShadowPassesPerFrame } = timings;
      Object.assign(metrics, { depthOnlyShadowPassesPerFrame, colourShadowPassesPerFrame });
    }
    if (reports.every((run) => run?.views?.[0]?.timings?.worldTransformsPerFrame !== undefined))
      Object.assign(metrics, sceneWork(timings));
    addShaderCounts(metrics, timings, reports, (run) => run?.views?.[i]?.timings);
    if (gpuMs !== null) metrics.gpuMs = gpuMs;
    if (!fps || !frameMs) throw invalid();
    const label = `${fixture} view ${i + 1}`;
    if (view.gpuSpread != null) {
      if (gpuMs === null) throw invalid('GPU spread without GPU frame time');
      const percentiles = gpuPercentiles(view.gpuSpread, invalid, label);
      if (reports.every((run) => run?.views?.[i]?.gpuSpread != null)) Object.assign(metrics, percentiles);
    }
    const cpuFrames = view.cpuFrames !== undefined;
    if (cpuFrames) Object.assign(metrics, frameIntervals(view));
    add(label, metrics);
    if (steps) addTimingSteps(timings, invalid, (name, values) => add(`${label} ${name}`, values));
    if (withDraws) {
      const blits = blitsInWindow(view, report.drawViews[i], invalid);
      if (reports.every((run) => recordedBlits(run?.drawViews?.[i]))) add(`${label} Blits`, blits);
    }
    const measured = { ...comparableDevice(device), mode: view.mode, ...(cpuFrames && { cpuFrames }) };
    if (view.cpuProfile !== undefined) {
      if (views.length !== 1 || renderThread !== 'page') throw invalid('CPU samples need one page view');
      coverage ??= {};
      add(`${label} CPU frame`, frameCpuMetrics(view, invalid, measured, coverage));
    }
    return measured;
  });
  const setup = { fixture, browser, frames, warmup, inGame, playShaders, renderThread, devices };
  if (from !== undefined) setup.from = from;
  if (gesture !== undefined) setup.gesture = gesture;
  if (steps) setup.steps = true;
  return { setup, rows, coverage };
}

/** A host GPU report of one settled capture. Only the preview server port may change between runs. */
function gpuRun(report, index, reports, { frameOnly }) {
  const { recording, capture, browser } = report ?? {};
  const {
    device,
    frames,
    mode,
    displayTicks,
    // A GPU recording made before playback was enabled held the editor clock.
    playShaders = false,
    warmupFrames,
    openingSha256: sha256,
    gpuSpread,
    timings,
    frameMs,
    draws,
  } = recording ?? {};
  const problem = (reason) => new Error(`Invalid GPU recording ${index + 1}: ${reason}`);
  const named = (value) => typeof value === 'string' && value.length > 0;
  if (
    !named(browser) ||
    !named(capture?.fixture) ||
    !named(device?.gpu) ||
    !hasViewSize(device.canvas) ||
    !URL.canParse(device.url) ||
    !/^[\da-f]{64}$/.test(sha256 ?? '')
  )
    throw problem('expected the browser, scene, named GPU, canvas, URL and opening PNG hash');
  if (typeof playShaders !== 'boolean') throw problem('expected a boolean playShaders setting');
  if (
    !positive(frames) ||
    frames !== capture.gpuTimeFrames ||
    !isCount(warmupFrames) ||
    !positive(displayTicks) ||
    (capture.saturate
      ? mode !== 'saturated' || displayTicks >= frames
      : mode !== 'display' || displayTicks !== frames) ||
    (capture.draws ? !Array.isArray(draws) : draws !== undefined)
  )
    throw problem('expected the requested frame count, display ticks and recording mode');

  const { gpuSamples, gpuPending, gpuDropped, gpuBusyShare, gpuMs, steps } = timings ?? {};
  if (
    !timings?.hasGpuTimer ||
    !gpuSpread ||
    !positive(gpuSamples) ||
    !isCount(gpuPending) ||
    !isCount(gpuDropped) ||
    gpuSamples + gpuPending + gpuDropped !== frames ||
    !Array.isArray(steps) ||
    !steps.length
  )
    throw problem('expected GPU results and counts covering all recorded frames');

  const rows = new Map();
  // Validate every step and draw even when only frame totals are comparable.
  const details = frameOnly ? new Map() : rows;
  const add = rowWriter(rows, problem, sha256);
  const { lowMs, medianMs, highMs } = gpuSpread;
  const frame = { lowMs, medianMs, highMs, gpuMs, frameMs, gpuBusyShare };
  if (reports.every((run) => run?.recording?.fps !== undefined)) frame.fps = recording.fps;
  if (reports.every((run) => run?.recording?.drawCallsPerFrame !== undefined))
    frame.drawCallsPerFrame = recording.drawCallsPerFrame;
  if (reports.every((run) => run?.recording?.timings?.worldTransformsPerFrame !== undefined))
    Object.assign(frame, sceneWork(timings));
  addShaderCounts(frame, timings, reports, (run) => run?.recording?.timings);
  if (draws) {
    const blits = blitWork(draws, problem);
    if (reports.every((run) => recordedBlits(run?.recording))) Object.assign(frame, blits);
  }
  add('GPU frame', frame);
  if (lowMs > medianMs || medianMs > highMs || !frameMs || gpuBusyShare !== gpuMs / frameMs)
    throw problem('inconsistent frame spread or busy share');
  addTimingSteps(timings, problem, (label, metrics) => add(label, metrics, details));
  for (const d of draws ?? []) {
    const key = [d?.step, d?.object, d?.material];
    if (!key.every((value) => typeof value === 'string')) throw problem('invalid draw label');
    add(`Draw ${JSON.stringify(key)}`, { gpuMs: d.gpuMs, callsPerFrame: d.callsPerFrame }, details);
  }
  const setup = { browser, capture, device: comparableDevice(device), mode, displayTicks, playShaders };
  if (frameOnly) setup.frameOnly = true;
  const coverage = { gpuSamples, gpuPending, gpuDropped };
  if (recording.host !== undefined) {
    const { processors, available, ...activity } = hostCoverage(recording.host, problem);
    setup.host = { processors, available };
    Object.assign(coverage, activity);
  }
  if (capture.cpu) add('CPU frame', frameCpuMetrics(recording, problem, setup, coverage));
  else if (recording.cpuProfile) throw problem('unexpected CPU samples');
  else if (recording.cpuMs !== undefined) add('CPU frame', { cpuMs: recording.cpuMs });
  const { framesPerDisplayFrame: count, warmupMs, calibrationFrames } = recording;
  // Match the warm-up budget in its own units. A faster build fits more draws into a timed warm-up.
  if (count === undefined && warmupMs === undefined && calibrationFrames === undefined) {
    setup.warmupFrames = warmupFrames;
  } else {
    if (
      !positive(count) ||
      Math.ceil(frames / count) !== displayTicks ||
      (typeof capture.saturate === 'number' && count !== capture.saturate) ||
      !isCount(calibrationFrames) ||
      (mode === 'saturated'
        ? !positive(warmupMs) || !warmupFrames || warmupFrames % count !== 0
        : warmupMs !== 0 || warmupFrames !== 0 || count !== 1)
    )
      throw problem('expected the selected frames per tick and warm-up budget');
    Object.assign(setup, { framesPerDisplayFrame: count, warmupMs, calibrationFrames });
    coverage.warmupFrames = warmupFrames;
  }
  return { setup, rows, sha256, coverage };
}

const editCounts = [
  'sceneUpdates',
  'resourceUpdates',
  'updatedFiles',
  'resourceRequests',
  'requestedFiles',
  'changedFileRequests',
  'updatesWhileLoading',
];

function editMetrics(timing, problem) {
  const { writeMs, writeToMessage, messageToReadyMs, writeToReady, updateSpanMs } = timing ?? {};
  const elapsed = (ms) => Number.isFinite(ms) && ms >= 0;
  const bounded = (time) => elapsed(time?.minMs) && elapsed(time.maxMs) && time.minMs <= time.maxMs;
  if (
    !elapsed(writeMs) ||
    !elapsed(messageToReadyMs) ||
    !elapsed(updateSpanMs) ||
    updateSpanMs > messageToReadyMs ||
    !bounded(writeToMessage) ||
    !bounded(writeToReady)
  )
    throw problem('missing or invalid edit times');
  if (
    !editCounts.every((key) => isCount(timing[key])) ||
    (!timing.sceneUpdates && !timing.resourceUpdates) ||
    timing.updatedFiles > timing.resourceUpdates ||
    timing.updatesWhileLoading > timing.resourceUpdates ||
    timing.requestedFiles > timing.resourceRequests ||
    timing.changedFileRequests > timing.resourceRequests
  )
    throw problem('inconsistent notifications or requests');
  const offsets = timing.writeOffsetsMs;
  if (
    offsets !== undefined &&
    (!Array.isArray(offsets) ||
      offsets.length < 2 ||
      offsets[0] !== 0 ||
      offsets.some((ms, i) => !elapsed(ms) || (i > 0 && ms < offsets[i - 1])) ||
      offsets.at(-1) > writeToReady.maxMs)
  )
    throw problem('invalid consecutive write times');
  const span = offsets?.at(-1);
  return {
    writeMs,
    ...(span !== undefined && {
      writeSpanMs: span,
      lastWriteToReadyMinMs: Math.max(0, writeToReady.minMs - span),
      lastWriteToReadyMaxMs: writeToReady.maxMs - span,
    }),
    writeToMessageMinMs: writeToMessage.minMs,
    writeToMessageMaxMs: writeToMessage.maxMs,
    updateSpanMs,
    messageToReadyMs,
    writeToReadyMinMs: writeToReady.minMs,
    writeToReadyMaxMs: writeToReady.maxMs,
    ...Object.fromEntries(editCounts.map((key) => [key, timing[key]])),
  };
}

function editRun(report, index) {
  const { passed, cpu, node, browser, vscodeBuild, renderThread, replaySha256, edits } = report ?? {};
  const { bundleSha256, extensionSha256 } = report ?? {};
  const web = report?.profile?.host === 'web';
  const problem = (reason) => new Error(`Invalid ${web ? 'web' : 'VS Code'} report ${index + 1}: ${reason}`);
  const digest = (s) => typeof s === 'string' && /^[\da-f]{64}$/.test(s);
  if (
    passed !== true ||
    ![cpu, node, browser, ...(web ? [] : [vscodeBuild])].every((s) => typeof s === 'string' && s) ||
    (web && (!hasViewSize(report.viewport) || vscodeBuild !== undefined)) ||
    !digest(bundleSha256) ||
    (extensionSha256 !== undefined && !digest(extensionSha256)) ||
    (replaySha256 !== undefined && !digest(replaySha256)) ||
    !Array.isArray(edits) ||
    !edits.length
  )
    throw problem('expected a passing gate with editor, host, bundle and edits');

  const setup = { cpu, node, browser, vscodeBuild, renderThread, replaySha256, edits: [] };
  if (web) setup.viewport = report.viewport;
  const rows = new Map();
  for (const edit of edits) {
    const { label, sha256, freshDiffPixels, stable, changed, captureState } = edit ?? {};
    if (rows.has(label)) throw problem(`duplicate edit ${label}`);
    if (
      typeof label !== 'string' ||
      !label ||
      !hasViewSize(edit) ||
      (!web && (changed !== true || stable !== true || captureState !== 'ready')) ||
      !digest(sha256?.before) ||
      !digest(sha256.after) ||
      sha256.before === sha256.after ||
      (report.profile === undefined && sha256.contents === null
        ? freshDiffPixels !== null
        : !digest(sha256.contents) || freshDiffPixels !== 0)
    )
      throw problem(`missing input or unverified image for ${label}`);
    rows.set(label, {
      output: sha256,
      metrics: web ? webEditMetrics(edit.timing, problem) : editMetrics(edit.timing, problem),
    });
    const writes = edit.timing.writeOffsetsMs?.length ?? 1;
    setup.edits.push({ label, width: edit.width, height: edit.height, writes });
  }
  const coverage = extensionSha256 ? { bundleSha256, extensionSha256 } : { bundleSha256 };
  return { setup, rows, coverage };
}

/** Count changes within each control and candidate pair before combining the runs. */
function pairedChanges(series) {
  const changes = [];
  let lower = 0;
  let higher = 0;
  for (let i = 0; i < series.length; i += 2) {
    const delta = series[i + 1] - series[i];
    changes.push(delta);
    if (delta < 0) lower++;
    if (delta > 0) higher++;
  }
  return {
    lower,
    equal: changes.length - lower - higher,
    higher,
    medianDelta: batchTimes(changes).medianMs,
  };
}

function changedField(left, right) {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  const key = [...keys].find((key) => !isDeepStrictEqual(left[key], right[key]));
  if (key === 'profile' && left.profile && right.profile)
    return 'profile.' + changedField(left.profile, right.profile);
  return key;
}

/** Each pair has a control first. Summarise runs independently to keep one slow process visible. */
export function compareReports(reports, options = {}) {
  const { frameOnly, steps } = options;
  if (!reports.length || reports.length % 2) throw new Error('Expected one or more before/after pairs');
  const allocations = reports.some((report) => report?.samplingIntervalBytes !== undefined);
  const gpu = reports.some((report) => report?.recording !== undefined);
  const edits = reports.some(
    (report) => report?.vscodeBuild !== undefined || (report?.profile && report?.edits !== undefined)
  );
  const jobs = reports.some((report) => report?.profile !== undefined);
  const uploads = reports.some((report) => report?.uploads !== undefined);
  const live = reports.some((report) => report?.views !== undefined && report?.frames !== undefined);
  const read = gpu ? gpuRun : edits ? editRun : uploads ? uploadRun : live ? liveFrameRun : run;
  if (frameOnly && (!gpu || allocations)) throw new Error('--frame-only requires GPU recordings');
  if (steps && (read !== liveFrameRun || allocations))
    throw new Error('--steps requires live frame recordings');
  const runs = allocations ? allocationRuns(reports) : reports.map((r, i) => read(r, i, reports, options));
  if (read === uploadRun && !allocations) compareReplyWindows(reports, runs);
  if (jobs) compareJobProfiles(reports, runs);
  const { setup, rows } = runs[0];
  const results = [];
  for (const [index, other] of runs.entries()) {
    if (!isDeepStrictEqual(setup, other.setup))
      throw new Error(
        `Report ${index + 1} used a different environment or workload (${changedField(setup, other.setup)})`
      );
    if ((edits || jobs) && !isDeepStrictEqual(runs[index % 2].coverage, other.coverage))
      throw new Error(
        `Report ${index + 1} used a different build or recording mode on the same side (${changedField(runs[index % 2].coverage, other.coverage)})`
      );
    if (rows.size !== other.rows.size) throw new Error(`Report ${index + 1} has different cases`);
  }
  for (const [label, { output, metrics }] of rows) {
    const keys = Object.keys(metrics);
    const values = runs.map(({ rows }, index) => {
      const row = rows.get(label);
      if (!row || !isDeepStrictEqual(row.output, output)) {
        const detail =
          jobs && row
            ? typeof output === 'string'
              ? ' (sha256)'
              : ` (${changedField(output, row.output)})`
            : '';
        throw new Error(`Report ${index + 1} differs for ${label}${detail}`);
      }
      if (
        keys.length !== Object.keys(row.metrics).length ||
        keys.some((key) => !Object.hasOwn(row.metrics, key))
      )
        throw new Error('Mixed profiled and unprofiled runs');
      return row.metrics;
    });
    for (const key of keys) {
      const series = values.map((item) => item[key]);
      const stats = (side) => batchTimes(series.filter((_, index) => index % 2 === side));
      const { medianMs: before, p90Ms: beforeP90 } = stats(0);
      const { medianMs: after, p90Ms: afterP90 } = stats(1);
      const percent = before ? (100 * (after - before)) / before : null;
      results.push({
        label,
        metric: key,
        before,
        after,
        ...(jobs && { beforeP90, afterP90 }),
        percent,
        series,
        paired: pairedChanges(series),
      });
    }
  }
  const result = { setup, pairs: runs.length / 2, results };
  if (allocations || gpu || uploads) result.sha256 = runs[0].sha256;
  if (allocations || gpu || edits || jobs) result.coverage = runs.map(({ coverage }) => coverage);
  else if (read === liveFrameRun && runs.some((run) => run.coverage))
    result.coverage = liveHostCoverage(runs);
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { out: { type: 'string' }, 'frame-only': { type: 'boolean' }, steps: { type: 'boolean' } },
  });
  const reports = await Promise.all(
    positionals.map(async (path) => JSON.parse(await readFile(path, 'utf8')))
  );
  const result = compareReports(reports, { frameOnly: values['frame-only'], steps: values.steps });
  if (result.coverage?.some((run) => run?.gpuSamples !== undefined || run?.hostWallMs !== undefined))
    console.table(result.coverage);
  if (values.out)
    await writeFile(values.out, JSON.stringify({ files: positionals, ...result }, null, 2) + '\n');
  console.table(
    result.results.map(({ label, metric, before, after, percent, paired }) => ({
      label,
      metric,
      before: +before.toFixed(4),
      after: +after.toFixed(4),
      percent: percent?.toFixed(1) ?? 'n/a',
      ...(result.pairs > 1 && {
        medianDelta: +paired.medianDelta.toFixed(4),
        'lower/equal/higher': `${paired.lower}/${paired.equal}/${paired.higher}`,
      }),
    }))
  );
}
