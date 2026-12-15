import { isDeepStrictEqual } from 'node:util';
import { summarizeJobs } from '../../packages/textscene-core/src/r3f/frameProfile/jobSummary.ts';
import { jobBuffers } from '../../packages/textscene-core/src/workers/jobBuffers.ts';

const count = (n) => Number.isSafeInteger(n) && n >= 0;
const ms = (n) => Number.isFinite(n) && n >= 0;
const digest = (s) => typeof s === 'string' && /^[\da-f]{64}$/.test(s);
const named = (s) => typeof s === 'string' && s.length > 0;
const usedWorker = (attempt) => attempt.postedMs !== null || attempt.outcome === 'send-failed';
const atlasSources = new Set([
  'light-atlas',
  'decal-atlas',
  'projector-atlas',
  'area-light-atlas',
  'padded-atlas',
]);
// Chromium rounds each time origin and worker mark independently.
const WORKER_CLOCK_TOLERANCE_MS = 2;

export function webEditMetrics(timing, problem) {
  const { startMs, applyMs, screenshotMs, writeOffsetsMs: starts } = timing ?? {};
  if (
    !ms(startMs) ||
    !ms(screenshotMs) ||
    !Array.isArray(starts) ||
    starts[0] !== 0 ||
    !Array.isArray(applyMs) ||
    applyMs.length !== starts.length ||
    starts.some(
      (offset, i) => !ms(offset) || !ms(applyMs[i]) || offset < (starts[i - 1] ?? 0) || offset > screenshotMs
    )
  )
    throw problem('missing or inconsistent web save times');
  for (const [i, offset] of starts.entries()) {
    if (offset + applyMs[i] > (starts[i + 1] ?? screenshotMs) + 1e-6)
      throw problem(`applyMs[${i}] extends past the next save or screenshot`);
  }
  return {
    writeToScreenshotMs: screenshotMs,
    applyMs: applyMs.reduce((sum, t) => sum + t, 0),
    writeSpanMs: starts.at(-1),
    lastWriteToScreenshotMs: screenshotMs - starts.at(-1),
  };
}

function validateAttempt(a, job, i, check) {
  const field = (key) => `attempts[${i}].${key}`;
  const valid = (test, key) => check(test, field(key));
  valid(['worker', 'sync', 'in-thread'].includes(a?.path), 'path');
  const worker = a.path === 'worker';
  const retry = ['start-failed', 'send-failed', 'worker-error'].includes(a.outcome);
  if (i + 1 < job.attempts.length) valid(worker && retry, 'outcome');
  else
    valid(
      a.outcome === job.outcome ||
        (job.outcome === 'failed' && a.outcome === 'success' && job.applyStartMs !== null),
      'outcome'
    );
  const previous = job.attempts[i - 1];
  valid(ms(a.startMs) && a.startMs >= (previous?.endMs ?? job.queuedMs), 'startMs');
  valid(
    ms(a.endMs) && a.endMs >= a.startMs && (retry ? a.endMs <= job.endedMs : a.endMs === job.endedMs),
    'endMs'
  );
  for (const key of ['workers', 'copiedInputBytes', 'transferredInputBytes']) valid(count(a[key]), key);
  if (a.path === 'sync') valid(a.workers === 0, 'workers');
  if (usedWorker(a)) valid(a.workers > 0, 'workers');
  valid(ms(a.startupMs) && a.startupMs <= a.endMs - a.startMs, 'startupMs');
  const sent = a.postedMs !== null;
  if (sent) {
    valid(worker && ms(a.postedMs) && a.postedMs - a.startMs === a.startupMs, 'postedMs');
    valid(a.copiedInputBytes + a.transferredInputBytes === job.inputBytes, 'copiedInputBytes');
  } else valid(!a.copiedInputBytes && !a.transferredInputBytes, 'copiedInputBytes');
  const failedLoad = a.outcome === 'failed' && a.path === 'in-thread' && a.executionStartMs === null;
  const measured = a.outcome === 'success' || (a.outcome === 'failed' && !failedLoad);
  if (!measured) {
    if (!worker) valid(a.startupMs === a.endMs - a.startMs, 'startupMs');
    for (const key of [
      'executionStartMs',
      'executionMs',
      'copiedOutputBytes',
      'transferredOutputBytes',
      'residualMs',
    ])
      valid(a[key] === null, key);
    return;
  }
  valid(worker === sent, 'postedMs');
  valid(ms(a.executionMs), 'executionMs');
  const tolerance = worker ? WORKER_CLOCK_TOLERANCE_MS : 1e-6;
  valid(
    ms(a.executionStartMs) &&
      a.executionStartMs >= (a.postedMs ?? a.startMs) - tolerance &&
      a.executionStartMs + a.executionMs <= a.endMs + tolerance,
    'executionStartMs'
  );
  if (!worker) {
    valid(a.startupMs === a.executionStartMs - a.startMs, 'startupMs');
    valid(a.executionMs === a.endMs - a.executionStartMs, 'executionMs');
  }
  valid(
    sent
      ? Number.isFinite(a.residualMs) && a.residualMs === a.endMs - a.postedMs - a.executionMs
      : a.residualMs === null,
    'residualMs'
  );
  for (const key of ['copiedOutputBytes', 'transferredOutputBytes']) valid(count(a[key]), key);
  if (a.outcome === 'success') check(count(job.outputBytes), 'outputBytes');
  check(
    a.copiedOutputBytes + a.transferredOutputBytes === (sent ? (job.outputBytes ?? 0) : 0),
    'outputBytes'
  );
}

function validUploadCpu({ uploads, uploadCpuMs, lastUploadMs }, start, knownStart) {
  const span = lastUploadMs - start;
  return ms(uploadCpuMs) && (knownStart && uploads === 1 ? uploadCpuMs === span : uploadCpuMs <= span + 1e-6);
}

function validateJob(job, { trace, atMs }, assertField, index) {
  const check = (test, field) => assertField(test, `jobs[${index}].${field}`);
  // The page reads atMs before copying the trace. Only the snapshot's end can advance during the copy.
  const at = (value, from = trace.startMs) => ms(value) && value >= from && value <= atMs;
  check(count(job?.id), 'id');
  check(named(job.kind) && Object.hasOwn(jobBuffers, job.kind), 'kind');
  check(['success', 'failed', 'cancelled'].includes(job.outcome), 'outcome');
  for (const key of ['inputBytes', 'queueDepth', 'staleReplies']) check(count(job[key]), key);
  check(at(job.queuedMs), 'queuedMs');
  check(at(job.endedMs, job.queuedMs), 'endedMs');
  check(Array.isArray(job.attempts) && (job.attempts.length || job.outcome === 'cancelled'), 'attempts');
  for (const [i, attempt] of job.attempts.entries()) validateAttempt(attempt, job, i, check);
  check(
    ms(job.queueMs) && job.queueMs === (job.attempts[0]?.startMs ?? job.endedMs) - job.queuedMs,
    'queueMs'
  );
  if (job.attempts.at(-1)?.outcome === 'success') {
    check(at(job.applyStartMs, job.endedMs), 'applyStartMs');
    check(
      job.outcome === 'success' ? at(job.appliedMs, job.applyStartMs) : job.appliedMs === null,
      'appliedMs'
    );
  } else {
    for (const key of ['outputBytes', 'applyStartMs', 'appliedMs']) check(job[key] === null, key);
  }
  check(Array.isArray(job.deliveries) && job.deliveries.length, 'deliveries');
  check(
    job.deliveries.some((use) => at(use?.requestedMs) && use.requestedMs <= job.queuedMs),
    'deliveries[0].requestedMs'
  );
  const holders = new Map();
  for (const [i, use] of job.deliveries.entries()) {
    const valid = (test, key) => check(test, `deliveries[${i}].${key}`);
    for (const key of ['view', 'revision', 'uploads', 'uploadBytes']) valid(count(use?.[key]), key);
    valid(use.revision <= trace.revision, 'revision');
    valid(use.index === undefined || use.index === i, 'index');
    const holder = use.view + '/' + use.revision;
    const previous = holders.get(holder);
    if (previous) {
      valid(use.index === i && previous.index !== undefined && previous.staleMs !== null, 'index');
      valid(use.requestedMs >= previous.staleMs, 'requestedMs');
    }
    holders.set(holder, use);
    valid(at(use.requestedMs), 'requestedMs');
    valid(use.staleMs === null || at(use.staleMs, use.requestedMs), 'staleMs');
    valid(
      job.outcome === 'success' && (use.staleMs === null || use.deliveredMs !== null)
        ? at(use.deliveredMs, Math.max(use.requestedMs, job.appliedMs))
        : use.deliveredMs === null,
      'deliveredMs'
    );
    if (use.uploads) {
      valid(use.deliveredMs !== null && at(use.firstUploadMs, use.deliveredMs), 'firstUploadMs');
      valid(at(use.lastUploadMs, use.firstUploadMs), 'lastUploadMs');
      valid(validUploadCpu(use, use.firstUploadMs, true), 'uploadCpuMs');
      valid(use.uploadBytes > 0, 'uploadBytes');
    } else {
      valid(use.uploadBytes === 0, 'uploadBytes');
      for (const key of ['firstUploadMs', 'lastUploadMs', 'uploadCpuMs']) valid(use[key] === null, key);
    }
    if (use.staleMs !== null)
      valid(
        use.firstFrame === null && use.staleMs >= (use.lastUploadMs ?? use.deliveredMs ?? use.requestedMs),
        'staleMs'
      );
    valid(use.frameSource === 'padded-atlas' ? count(use.frameJob) : use.frameJob === undefined, 'frameJob');
    if (use.firstFrame === null) {
      valid(use.uploadDelivery === undefined, 'uploadDelivery');
      valid(use.frameSource === undefined, 'frameSource');
      valid(use.frameRevision === null, 'frameRevision');
      valid(use.frameMs === null, 'frameMs');
      valid(use.lastUploadAtFrameMs === undefined, 'lastUploadAtFrameMs');
    } else {
      valid(count(use.firstFrame) && use.firstFrame > 0, 'firstFrame');
      const atlas = atlasSources.has(use.frameSource) && job.kind === 'noise-texture-2d';
      valid(use.frameSource === undefined || atlas, 'frameSource');
      let owner = use;
      if (use.uploadDelivery !== undefined) {
        owner = job.deliveries[use.uploadDelivery];
        valid(
          count(use.uploadDelivery) &&
            owner?.index === use.uploadDelivery &&
            owner !== use &&
            owner.uploadDelivery === undefined &&
            owner.view === use.view &&
            owner.uploads &&
            (owner.staleMs === null
              ? owner.firstFrame === use.firstFrame &&
                owner.frameMs === use.frameMs &&
                owner.frameRevision === use.frameRevision
              : owner.staleMs <= use.frameMs &&
                (owner.staleMs >= use.deliveredMs ||
                  (owner.index < i && owner.revision <= use.revision && owner.staleMs <= use.requestedMs))),
          'uploadDelivery'
        );
      }
      valid((owner.uploads || atlas) && use.deliveredMs !== null, 'firstFrame');
      valid(
        count(use.frameRevision) && use.frameRevision >= use.revision && use.frameRevision <= trace.revision,
        'frameRevision'
      );
      if (use.lastUploadAtFrameMs === null)
        valid(
          (owner !== use || atlas) && use.uploads && use.firstUploadMs >= use.frameMs,
          'lastUploadAtFrameMs'
        );
      else if (use.lastUploadAtFrameMs !== undefined)
        valid(
          use.uploads > 1 &&
            at(use.lastUploadAtFrameMs, use.firstUploadMs) &&
            use.lastUploadMs >= use.frameMs,
          'lastUploadAtFrameMs'
        );
      valid(
        at(
          use.frameMs,
          Math.max(
            use.deliveredMs,
            use.lastUploadAtFrameMs === undefined ? (use.lastUploadMs ?? 0) : (use.lastUploadAtFrameMs ?? 0),
            owner === use ? 0 : (owner.lastUploadAtFrameMs ?? owner.lastUploadMs)
          )
        ),
        'frameMs'
      );
    }
  }
}

function validateFrames(jobs, assertField) {
  const draws = [];
  const padded = new Map();
  const inputs = new Map();
  const key = (id, use) => [id, use.view, use.firstFrame, use.frameRevision, use.frameMs].join('/');
  for (const job of jobs) {
    if (job.kind !== 'padded-atlas') continue;
    for (const use of job.deliveries) {
      if (use.firstFrame !== null) padded.set(key(job.id, use), job.queuedMs);
    }
  }
  for (const [i, job] of jobs.entries()) {
    for (const [j, use] of job.deliveries.entries()) {
      if (use.firstFrame === null) continue;
      const field = `jobs[${i}].deliveries[${j}]`;
      draws.push({ use, field });
      if (use.frameJob === undefined) continue;
      const input = inputs.get(use.frameJob);
      assertField(
        padded.get(key(use.frameJob, use)) >= job.appliedMs && (input === undefined || input === job.id),
        `${field}.frameJob`
      );
      inputs.set(use.frameJob, job.id);
    }
  }
  // A view reports one revision and timestamp per frame. Job order need not match draw order.
  draws.sort((a, b) => a.use.view - b.use.view || a.use.firstFrame - b.use.firstFrame);
  for (let i = 1; i < draws.length; i++) {
    const { use, field } = draws[i];
    const previous = draws[i - 1].use;
    if (use.view !== previous.view) continue;
    const same = use.firstFrame === previous.firstFrame;
    for (const key of ['frameMs', 'frameRevision'])
      assertField(same ? use[key] === previous[key] : use[key] >= previous[key], `${field}.${key}`);
  }
}

function validateEvents(trace, assertField) {
  const { jobs, uploads, summary } = trace;
  assertField(Array.isArray(uploads) && uploads.length === summary.uploads, 'sample.trace.uploads');
  const uses = new Map();
  for (const job of jobs) {
    for (const use of job.deliveries) {
      uses.set([job.id, use.view, use.revision, use.index].join('/'), {
        use,
        count: 0,
        bytes: 0,
        cpu: 0,
        end: use.firstUploadMs,
      });
    }
  }
  let previousEnd = trace.startMs;
  for (const [i, event] of uploads.entries()) {
    const valid = (test, key) => assertField(test, `uploads[${i}].${key}`);
    for (const key of ['job', 'view', 'revision', 'bytes']) valid(count(event?.[key]), key);
    valid(event.delivery === undefined || count(event.delivery), 'delivery');
    const row = uses.get([event.job, event.view, event.revision, event.delivery].join('/'));
    valid(row && row.use.uploads, 'job/view/revision/delivery');
    valid(
      ms(event.atMs) &&
        event.atMs >= previousEnd - 1e-6 &&
        event.atMs <= row.use.lastUploadMs &&
        (row.count || event.atMs === row.use.firstUploadMs),
      'atMs'
    );
    const end = event.atMs + event.cpuMs;
    valid(ms(event.cpuMs) && end <= row.use.lastUploadMs + 1e-6, 'cpuMs');
    const frameEnd = row.use.lastUploadAtFrameMs;
    if (frameEnd != null) {
      if (Math.abs(end - frameEnd) < 1e-6) row.reachedFrameEnd = true;
      else if (end > frameEnd) valid(row.reachedFrameEnd && event.atMs >= row.use.frameMs, 'atMs');
    }
    row.count++;
    row.bytes += event.bytes;
    row.cpu += event.cpuMs;
    previousEnd = row.end = end;
  }
  for (const { use, count, bytes, cpu, end, reachedFrameEnd } of uses.values()) {
    assertField(count === use.uploads && bytes === use.uploadBytes, 'sample.trace.uploads totals');
    if (use.lastUploadAtFrameMs != null)
      assertField(reachedFrameEnd, 'sample.trace.uploads lastUploadAtFrameMs');
    if (count)
      assertField(
        Math.abs(cpu - use.uploadCpuMs) < 1e-6 && Math.abs(end - use.lastUploadMs) < 1e-6,
        'sample.trace.uploads timing'
      );
  }
}

function validateTrace({ sample, mode }, assertField) {
  const { trace, revision } = sample;
  if (mode === 'off') {
    assertField(trace === null, 'sample.trace');
    return [];
  }
  assertField(trace?.version === 1, 'sample.trace.version');
  assertField(trace.revision === revision, 'sample.trace.revision');
  assertField(ms(trace.timeOrigin), 'sample.trace.timeOrigin');
  assertField(ms(trace.startMs) && trace.startMs <= sample.atMs, 'sample.trace.startMs');
  assertField(ms(trace.endMs) && trace.endMs >= sample.atMs, 'sample.trace.endMs');
  assertField(trace.overflow === 0, 'sample.trace.overflow');
  assertField(Array.isArray(trace.jobs), 'sample.trace.jobs');
  const ids = new Set();
  for (const [i, job] of trace.jobs.entries()) {
    validateJob(job, sample, assertField, i);
    assertField(!ids.has(job.id), `jobs[${i}].id`);
    ids.add(job.id);
  }
  validateFrames(trace.jobs, assertField);
  const summary = summarizeJobs(trace.jobs);
  for (const [key, value] of Object.entries(summary))
    assertField(trace.summary?.[key] === value, `summary.${key}`);
  if (mode === 'events') validateEvents(trace, assertField);
  else assertField(trace.uploads === undefined, 'sample.trace.uploads');
  return trace.jobs;
}
function jobMetrics({ jobs, timing, submissions, draws }) {
  const summary = summarizeJobs(jobs);
  const metrics = {
    jobCount: jobs.length,
    jobAttempts: summary.attempts,
    jobCancelled: summary.cancelled,
    jobFailed: summary.failed,
    jobStale: summary.stale,
    jobDiscarded: summary.discarded,
    jobDiscardedInFlightMs: summary.discardedInFlightMs,
    jobDiscardedUnmeasured: summary.discardedUnmeasured,
    jobMeasured: summary.measured,
    jobUploads: 0,
    jobUploadBytes: 0,
  };
  function add(key, value) {
    if (value !== null) metrics[key] = (metrics[key] ?? 0) + value;
  }
  add('jobPeak', summary.peak);
  add('jobDiscardedMs', summary.discardedMs);
  for (const job of jobs) {
    add('jobQueueMs', job.queueMs);
    for (const a of job.attempts) {
      add('jobStartupMs', a.startupMs);
      add('jobExecutionMs', a.executionMs);
      add('jobResidualMs', a.residualMs);
      add('jobInputCopyBytes', a.copiedInputBytes);
      add('jobInputTransferBytes', a.transferredInputBytes);
      add('jobOutputCopyBytes', a.copiedOutputBytes);
      add('jobOutputTransferBytes', a.transferredOutputBytes);
    }
    if (job.appliedMs !== null) {
      add('jobApplicationMs', job.appliedMs - job.endedMs);
      add('jobWaitingToApplyMs', job.applyStartMs - job.endedMs);
      add('jobWrapMs', job.appliedMs - job.applyStartMs);
    }
  }
  for (const call of submissions) {
    metrics.jobUploads += call.uploads;
    metrics.jobUploadBytes += call.uploadBytes;
    add('jobUploadCpuMs', call.uploadCpuMs);
  }
  const frames = [];
  for (const use of draws) {
    metrics.slowestJobToFrameMs = Math.max(metrics.slowestJobToFrameMs ?? 0, use.frameMs - use.requestedMs);
    frames.push(use.frameMs);
  }
  function fromWrite(key, frame) {
    const max = frame - timing.startMs;
    if (timing.roundTripMs === undefined) metrics[key + 'Ms'] = max;
    else {
      metrics[key + 'MinMs'] = Math.max(0, max - timing.roundTripMs);
      metrics[key + 'MaxMs'] = max;
    }
  }
  if (frames.length) {
    const first = Math.min(...frames),
      last = Math.max(...frames);
    if (timing) {
      fromWrite('writeToFirstJobFrame', first);
      fromWrite('writeToLastJobFrame', last);
      const offsets = timing.writeOffsetsMs;
      if (offsets?.length > 1 && last - timing.startMs >= offsets.at(-1))
        fromWrite('lastWriteToLastJobFrame', last - offsets.at(-1));
    } else {
      metrics.openingFirstJobFrameMs = first;
      metrics.openingLastJobFrameMs = last;
    }
  }
  return metrics;
}

function validatePageUploads({ uploads, knownBytes }, trace, assertField) {
  const images = trace.jobs.filter((job) => job.kind !== 'noise-texture-3d');
  const totals = summarizeJobs(images);
  assertField(totals.uploads <= uploads.length, 'uploads.length');
  assertField(totals.uploadBytes <= knownBytes, 'knownBytes');
  // The page wraps the prototype. Its array call must fit inside the renderer's submission.
  const page = uploads.filter((call) => call.source === undefined || call.source === 'array');
  const inside = (call, start, end) => call.atMs >= start && call.atMs + call.ms <= end + 1e-6;
  if (trace.uploads) {
    const ids = new Set(images.map((job) => job.id));
    let next = 0;
    for (const [i, event] of trace.uploads.entries()) {
      if (!ids.has(event.job)) continue;
      while (next < page.length) {
        const call = page[next];
        if (call.bytes === event.bytes && inside(call, event.atMs, event.atMs + event.cpuMs)) break;
        next++;
      }
      assertField(next < page.length, `uploads[${i}] page call`);
      next++;
    }
    return;
  }
  // Compact deliveries can interleave. Reserve exact matches and only bound ambiguous groups.
  const available = new Set(page);
  const uses = images.flatMap((job) => job.deliveries).filter((use) => use.uploads);
  for (const use of uses.sort((a, b) => a.uploads - b.uploads)) {
    const possible = [...available].filter(
      (call) =>
        inside(call, use.firstUploadMs, use.lastUploadMs) &&
        call.ms <= use.uploadCpuMs + 1e-6 &&
        (use.uploads === 1 ? call.bytes === use.uploadBytes : call.bytes <= use.uploadBytes)
    );
    const bytes = possible.reduce((sum, call) => sum + call.bytes, 0);
    assertField(possible.length >= use.uploads && bytes >= use.uploadBytes, 'uploads page calls');
    if (possible.length === use.uploads) {
      // The outer measurement also includes time before the first page call and after the last.
      const last = possible.at(-1);
      const overhead = possible[0].atMs - use.firstUploadMs + (use.lastUploadMs - last.atMs - last.ms);
      const cpu = possible.reduce((sum, call) => sum + call.ms, overhead);
      assertField(bytes === use.uploadBytes && cpu <= use.uploadCpuMs + 1e-6, 'uploads page totals');
      for (const call of possible) available.delete(call);
    } else if (use.firstUploadMs === use.lastUploadMs && use.uploads === 1) available.delete(possible[0]);
  }
}

function validateProbe({ textureWork: probe, uploads }, jobs, atMs, assertField) {
  // The two page probes are read separately, before the job sample, even in a control run.
  for (const key of ['replyTimes', 'statusAttached', 'statusDetached']) {
    const times = probe[key];
    assertField(
      times?.every((t) => t <= atMs),
      `sample.atMs before textureWork.${key}`
    );
    assertField(
      times.every((t, i) => !i || t >= times[i - 1]),
      `textureWork.${key} order`
    );
  }
  assertField(
    probe.statusDetached.every((t, i) => t >= probe.statusAttached[i]),
    'textureWork.statusDetached'
  );
  assertField(
    uploads.every((call) => call.atMs + call.ms <= atMs + 1e-6),
    'sample.atMs before uploads'
  );
  // The two listeners run on the page thread, even when several workers or contexts are active.
  assertField(
    uploads.every((call, i) => !i || call.atMs + 1e-6 >= uploads[i - 1].atMs + uploads[i - 1].ms),
    'uploads order'
  );
  assertField(
    probe.longTasks.every((task, i) => !i || task.startTime >= probe.longTasks[i - 1].startTime),
    'textureWork.longTasks order'
  );
  // The Long Tasks API reports whole milliseconds.
  assertField(
    probe.longTasks.every((task) => task.startTime + task.duration <= atMs + 1),
    'sample.atMs before textureWork.longTasks'
  );
  let replies = 0;
  const successful = [];
  assertField(count(probe.workers), 'textureWork.workers');
  for (const kind of Object.keys(jobBuffers)) {
    const counts = probe.jobs?.[kind];
    for (const key of ['replies', 'sent', 'sendFailures', 'errorReplies'])
      assertField(count(counts?.[key]), `textureWork.jobs.${kind}.${key}`);
    assertField(probe.workers || !(counts.sent || counts.sendFailures), 'textureWork.workers');
    assertField(counts.replies + counts.errorReplies <= counts.sent, `textureWork.jobs.${kind}.replies`);
    replies += counts.replies;
    if (!jobs) continue;
    const attempts = jobs
      .filter((job) => job.kind === kind)
      .flatMap((job) => job.attempts)
      .filter((a) => a.path === 'worker');
    assertField(
      attempts.every((a) => !usedWorker(a) || a.workers <= probe.workers),
      'textureWork.workers'
    );
    const answered = attempts.filter((a) => a.outcome === 'success');
    successful.push(...answered);
    const observed = {
      replies: answered.length,
      errorReplies: attempts.filter((a) => a.outcome === 'failed').length,
      sent: attempts.filter((a) => a.postedMs !== null).length,
      sendFailures: attempts.filter((a) => a.outcome === 'send-failed').length,
    };
    for (const [key, value] of Object.entries(observed))
      assertField(counts[key] === value, `textureWork.jobs.${kind}.${key}`);
  }
  assertField(replies === probe.replies, 'textureWork.replies');
  assertField(probe.replyTimes?.length === replies, 'textureWork.replyTimes');
  // The page listener runs just before the runner for each reply, even when workers finish out of order.
  successful.sort((a, b) => a.endMs - b.endMs || a.postedMs - b.postedMs);
  for (const [i, attempt] of successful.entries()) {
    const time = probe.replyTimes[i];
    const finished = attempt.executionStartMs + attempt.executionMs - WORKER_CLOCK_TOLERANCE_MS;
    assertField(
      time >= Math.max(attempt.postedMs, finished, successful[i - 1]?.endMs ?? 0) && time <= attempt.endMs,
      `textureWork.replyTimes[${i}]`
    );
  }
}

function checkCapture(window, time, assertField) {
  const { i, timing, begin, sample } = window;
  if (timing?.screenshotMs !== undefined) {
    assertField(time - begin <= timing.screenshotMs + 1e-6, `edits[${i - 1}].timing.screenshotMs`);
  }
  assertField(time >= begin && time <= sample.atMs + 1e-6, `samples[${i}] window`);
}

function assignDeltas(windows, uses, assertField) {
  for (const window of windows) {
    const prefix = `samples[${window.i}].submissions`;
    const changes = window.sample.submissions;
    assertField(Array.isArray(changes), prefix);
    for (const [i, delta] of changes.entries()) {
      const valid = (test, field) => assertField(test, `${prefix}[${i}].${field}`);
      valid(count(delta?.job) && count(delta.delivery), 'job/delivery');
      const total = uses.get(delta.job + '/' + delta.delivery);
      valid(total && total.window !== window, 'job/delivery');
      valid(count(delta.uploads) && delta.uploads > 0, 'uploads');
      valid(count(delta.uploadBytes) && delta.uploadBytes > 0, 'uploadBytes');
      valid(ms(delta.lastUploadMs) && delta.lastUploadMs <= total.use.lastUploadMs, 'lastUploadMs');
      checkCapture(window, delta.lastUploadMs, assertField);
      if (!total.window) valid(total.first === window, 'firstUploadMs');
      const start = Math.max(window.begin, total.end);
      valid(validUploadCpu(delta, start, !total.window), 'uploadCpuMs');
      if (total.frameEnd === window) {
        const end = total.use.lastUploadAtFrameMs;
        valid(
          delta.lastUploadMs === end || (delta.uploads > 1 && delta.lastUploadMs >= total.use.frameMs),
          'lastUploadAtFrameMs'
        );
        total.frameEnd = null;
      }
      total.window = window;
      total.uploads += delta.uploads;
      total.bytes += delta.uploadBytes;
      total.cpu += delta.uploadCpuMs;
      total.end = delta.lastUploadMs;
      window.submissions.push(delta);
    }
  }
  for (const [key, { use, uploads, bytes, cpu, end, frameEnd }] of uses) {
    assertField(
      uploads === use.uploads &&
        bytes === use.uploadBytes &&
        Math.abs(cpu - use.uploadCpuMs) < 1e-6 &&
        end === use.lastUploadMs &&
        !frameEnd,
      `samples.submissions totals for job/delivery ${key}`
    );
  }
}

function assignResults(windows, trace, assertField) {
  const locate = (time, field) => {
    const window = windows.find(({ begin, sample }) => time >= begin && time <= sample.atMs);
    assertField(window, `${field} window`);
    checkCapture(window, time, assertField);
    return window;
  };
  const compact = windows.some(({ sample }) => sample.submissions !== undefined);
  assertField(!trace.uploads || !compact, 'samples.submissions');
  const uses = new Map();
  for (const [i, job] of trace.jobs.entries()) {
    for (const [j, use] of job.deliveries.entries()) {
      const field = `jobs[${i}].deliveries[${j}]`;
      const at = (key) => locate(use[key], field + '.' + key);
      const request = at('requestedMs');
      assertField(
        use.revision >= request.previousRevision && use.revision <= request.sample.revision,
        `samples[${request.i}].revision`
      );
      if (use.deliveredMs !== null) at('deliveredMs');
      if (use.staleMs !== null) at('staleMs');
      if (use.frameMs !== null) {
        const draw = at('frameMs');
        assertField(
          use.frameRevision >= draw.previousRevision && use.frameRevision <= draw.sample.revision,
          `samples[${draw.i}].frameRevision`
        );
        draw.draws.push(use);
      }
      if (!use.uploads) continue;
      const first = at('firstUploadMs');
      const last = at('lastUploadMs');
      const frameEnd = use.lastUploadAtFrameMs == null ? null : at('lastUploadAtFrameMs');
      if (trace.uploads) continue;
      if (compact) {
        uses.set(job.id + '/' + j, {
          use,
          first,
          frameEnd,
          uploads: 0,
          bytes: 0,
          cpu: 0,
          end: use.firstUploadMs,
        });
      } else {
        // Older compact reports can prove the allocation only when all calls fit one sample.
        assertField(first === last, `samples[${first.i}].submissions missing for ${field}`);
        first.submissions.push(use);
      }
    }
  }
  if (compact) assignDeltas(windows, uses, assertField);
  if (!trace.uploads) {
    for (const { i, submissions, begin } of windows) {
      const singles = submissions.filter((call) => call.uploads === 1);
      // At a shared end time the positive-duration call precedes any rounded zeroes.
      singles.sort((a, b) => a.lastUploadMs - b.lastUploadMs || b.uploadCpuMs - a.uploadCpuMs);
      let end = begin;
      for (const call of singles) {
        assertField(call.lastUploadMs - call.uploadCpuMs >= end - 1e-6, `samples[${i}].submissions overlap`);
        end = call.lastUploadMs;
      }
    }
    return;
  }
  for (const [i, call] of trace.uploads.entries()) {
    const window = locate(call.atMs, `uploads[${i}].atMs`);
    checkCapture(window, call.atMs + call.cpuMs, assertField);
    window.submissions.push({ uploads: 1, uploadBytes: call.bytes, uploadCpuMs: call.cpuMs });
  }
}

function comparisonWindows(report, run, index) {
  const assertField = (test, field) => {
    if (!test) throw new Error(`Invalid job recording ${index + 1}: ${field}`);
  };
  const profile = report.profile;
  assertField(profile?.version === 1, 'profile.version');
  const { mode, sample, samples, fresh, host } = profile;
  assertField(['off', 'jobs', 'events'].includes(mode), 'profile.mode');
  assertField(host === (report.vscodeBuild ? 'vscode' : 'web'), 'profile.host');
  assertField(count(sample?.revision), 'sample.revision');
  assertField(ms(sample.atMs), 'sample.atMs');
  assertField(named(sample.gpu), 'sample.gpu');
  const jobs = validateTrace(profile, assertField);
  const setup = run.setup;
  setup.profile = { version: 1, host, gpu: sample.gpu };
  run.coverage = { ...run.coverage, mode };
  if (!report.edits) {
    assertField(digest(profile.bundleSha256), 'bundleSha256');
    assertField(digest(profile.workloadSha256), 'workloadSha256');
    assertField(named(profile.cpu), 'cpu');
    assertField(named(profile.node), 'node');
    Object.assign(setup.profile, {
      cpu: profile.cpu,
      node: profile.node,
      workloadSha256: profile.workloadSha256,
    });
    run.coverage.bundleSha256 = profile.bundleSha256;
    validateProbe(report, mode === 'off' ? null : jobs, sample.atMs, assertField);
    if (sample.trace) validatePageUploads(report, sample.trace, assertField);
    const row = run.rows.get(report.fixture);
    row.metrics.openingSampleMs = sample.atMs;
    const uses = jobs.flatMap((job) => job.deliveries);
    return [{ row, jobs, submissions: uses, draws: uses.filter((use) => use.frameMs !== null) }];
  }
  assertField(digest(report.replaySha256), 'replaySha256');
  if (host === 'vscode') assertField(digest(report.extensionSha256), 'extensionSha256');
  assertField(Array.isArray(samples) && samples.length === report.edits.length + 1, 'samples');
  assertField(Array.isArray(fresh) && fresh.length === report.edits.length, 'fresh');
  assertField(
    sample.revision === samples.at(-1)?.revision && sample.atMs === samples.at(-1)?.atMs,
    'sample.revision/atMs'
  );
  const windows = [];
  let start = sample.trace?.startMs ?? 0;
  let jobIndex = 0;
  for (const [i, s] of samples.entries()) {
    const valid = (r) =>
      count(r?.revision) &&
      ms(r.atMs) &&
      digest(r.rgbaSha256) &&
      count(r.width) &&
      count(r.height) &&
      r.width &&
      r.height;
    assertField(valid(s) && s.atMs >= start, `samples[${i}]`);
    const previousRevision = samples[i - 1]?.revision ?? 0;
    assertField(s.revision >= previousRevision, `samples[${i}].revision`);
    let row;
    if (i === 0) {
      setup.profile.opening = { width: s.width, height: s.height };
      let name = 'Opening';
      while (run.rows.has(name)) name += ' (load)';
      row = { output: s.rgbaSha256, metrics: { openingSampleMs: s.atMs } };
      run.rows.set(name, row);
    } else {
      const image = fresh[i - 1];
      const edit = report.edits[i - 1];
      assertField(
        valid(image) &&
          image.rgbaSha256 === s.rgbaSha256 &&
          s.width === image.width &&
          s.height === image.height &&
          s.width === edit.width &&
          s.height === edit.height,
        `fresh[${i - 1}]`
      );
      assertField(s.rgbaSha256 !== samples[i - 1].rgbaSha256, `samples[${i}].rgbaSha256 unchanged`);
      row = run.rows.get(edit.label);
      row.output = { ...row.output, rgbaSha256: s.rgbaSha256 };
    }
    if (mode !== 'off') assertField(Array.isArray(s.jobIds), `samples[${i}].jobIds`);
    const batch = jobs.slice(jobIndex, jobIndex + (s.jobIds?.length ?? 0));
    assertField(
      isDeepStrictEqual(
        batch.map((job) => job.id),
        s.jobIds ?? []
      ),
      `samples[${i}].jobIds`
    );
    jobIndex += batch.length;
    const timing = report.edits[i - 1]?.timing;
    let begin = timing?.startMs ?? 0;
    if (i) {
      assertField(
        ms(timing.startMs) && timing.startMs >= start && timing.startMs <= s.atMs,
        `edits[${i - 1}].timing.startMs`
      );
      const elapsed = s.atMs - timing.startMs;
      if (host === 'vscode') {
        assertField(ms(timing.roundTripMs), `edits[${i - 1}].timing.roundTripMs`);
        // The driver sums only the synchronous writes, excluding any waits between them.
        assertField(timing.writeMs <= elapsed + 1e-6, `edits[${i - 1}].timing.writeMs`);
        for (const key of ['writeToMessage', 'writeToReady']) {
          const { minMs, maxMs } = timing[key];
          assertField(
            maxMs <= elapsed && minMs === Math.max(0, maxMs - timing.roundTripMs),
            `edits[${i - 1}].timing.${key}`
          );
        }
        assertField(
          Math.abs(timing.writeToReady.maxMs - timing.writeToMessage.maxMs - timing.messageToReadyMs) < 1e-6,
          `edits[${i - 1}].timing.messageToReadyMs`
        );
        // The webview marks the first notification before processing it, on the same clock as the jobs.
        begin += timing.writeToMessage.maxMs;
      } else assertField(timing.screenshotMs <= elapsed, `edits[${i - 1}].timing.screenshotMs`);
    }
    const window = {
      i,
      row,
      jobs: batch,
      timing,
      begin,
      sample: s,
      previousRevision,
      draws: [],
      submissions: [],
    };
    for (const job of batch) {
      assertField(
        job.queuedMs >= begin &&
          job.endedMs <= s.atMs &&
          job.deliveries.some((use) => use.requestedMs >= begin && use.requestedMs <= s.atMs),
        `samples[${i}].jobIds window`
      );
      checkCapture(window, job.appliedMs ?? job.applyStartMs ?? job.endedMs, assertField);
      if (timing?.writeToReady) {
        // A new build used in the final scene holds the view pending through delivery.
        for (const use of job.deliveries) {
          if (use.frameRevision !== s.revision || use.frameMs > s.atMs || use.requestedMs > job.appliedMs)
            continue;
          assertField(
            use.deliveredMs <= timing.startMs + timing.writeToReady.maxMs + 1e-6,
            `edits[${i - 1}].timing.writeToReady`
          );
        }
      }
    }
    windows.push(window);
    start = s.atMs;
  }
  assertField(jobIndex === jobs.length, 'samples.jobIds');
  if (mode !== 'off') assignResults(windows, sample.trace, assertField);
  return windows;
}

/** @canonical validate job recordings and add comparable stage timings to each workload row */
export function compareJobProfiles(reports, runs) {
  const windows = reports.map((report, i) => comparisonWindows(report, runs[i], i));
  if (reports.some((report) => report.profile.mode === 'off')) return;
  for (let i = 0; i < windows[0].length; i++) {
    const all = windows.map((list) => list[i]);
    const missing = all.findIndex((entry) => !entry);
    if (missing !== -1)
      throw new Error(`Report ${missing + 1} used a different workload (missing sample ${i})`);
    const samples = all.map(jobMetrics);
    for (const key of Object.keys(samples[0])) {
      // Cancellation can leave an entire window without a measured stage.
      if (samples.every((sample) => key in sample))
        all.forEach(({ row }, j) => {
          row.metrics[key] = samples[j][key];
        });
    }
  }
}
