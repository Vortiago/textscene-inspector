import { isDeepStrictEqual } from 'node:util';
import { summarizeJobs } from '../../packages/textscene-core/src/r3f/frameProfile/jobSummary.ts';
import { jobPolicy } from '../../packages/textscene-core/src/workers/jobPolicy.ts';
import { jobBufferBytes, jobBuffers } from '../../packages/textscene-core/src/workers/jobBuffers.ts';
import { isImportStepName } from '../../packages/textscene-core/src/workers/importSteps.ts';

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
  const { startMs, applyMs, screenshotMs, statusClearMs, writeOffsetsMs: starts } = timing ?? {};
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
  if (
    statusClearMs !== undefined &&
    statusClearMs !== null &&
    (!ms(statusClearMs) ||
      statusClearMs < starts.at(-1) ||
      statusClearMs + 1e-6 < starts.at(-1) + applyMs.at(-1) ||
      statusClearMs > screenshotMs)
  )
    throw problem('expected statusClearMs between the last save completing and the screenshot');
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
    // A failed send clears postedMs but keeps startup measured up to the send.
    if (!usedWorker(a)) valid(a.startupMs === a.endMs - a.startMs, 'startupMs');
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

function uploadSpan(start, end, use) {
  let span = end - start;
  // A compact window may include part of the wait from the last pre-draw upload to the draw.
  if (use?.lastUploadAtFrameMs != null)
    span -= Math.max(0, Math.min(end, use.frameMs) - Math.max(start, use.lastUploadAtFrameMs));
  return span;
}

function validUploadCpu({ uploads, uploadCpuMs, lastUploadMs }, start, knownStart, use) {
  const span = uploadSpan(start, lastUploadMs, use);
  return ms(uploadCpuMs) && (knownStart && uploads === 1 ? uploadCpuMs === span : uploadCpuMs <= span + 1e-6);
}

function validateJob(job, { trace, atMs }, assertField, index) {
  const check = (test, field) => assertField(test, `jobs[${index}].${field}`);
  // Older synchronous recordings stamped the page time just before copying the trace.
  const at = (value, from = trace.startMs) => ms(value) && value >= from && value <= atMs;
  check(count(job?.id), 'id');
  check(named(job.kind) && Object.hasOwn(jobBuffers, job.kind), 'kind');
  check(['success', 'failed', 'cancelled'].includes(job.outcome), 'outcome');
  for (const key of ['inputBytes', 'staleReplies']) check(count(job[key]), key);
  check(at(job.queuedMs), 'queuedMs');
  check(at(job.endedMs, job.queuedMs), 'endedMs');
  check(Array.isArray(job.attempts) && (job.attempts.length || job.outcome === 'cancelled'), 'attempts');
  for (const [i, attempt] of job.attempts.entries()) validateAttempt(attempt, job, i, check);
  check(
    ms(job.queueMs) && job.queueMs === (job.attempts[0]?.startMs ?? job.endedMs) - job.queuedMs,
    'queueMs'
  );
  if (isImportStepName(job.kind)) {
    // runImportStep returns its result to the importer on the same thread.
    check(job.attempts.length === 1 && job.attempts[0].path === 'sync', 'attempts');
    check(job.outcome !== 'cancelled', 'outcome');
    check(job.queueDepth === null, 'queueDepth');
    check(job.schedule === undefined, 'schedule');
    check(job.staleReplies === 0, 'staleReplies');
    if (job.outcome === 'failed') check(job.outputBytes === null, 'outputBytes');
    check(job.applyStartMs === null, 'applyStartMs');
    check(job.appliedMs === null, 'appliedMs');
    check(Array.isArray(job.deliveries) && job.deliveries.length === 0, 'deliveries');
    return;
  }
  const unmeasured = job.schedule === undefined && job.attempts[0]?.path !== 'worker';
  check(count(job.queueDepth) || (unmeasured && job.queueDepth === null), 'queueDepth');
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
  // Each CLI capture mounts one scene, so it includes the request that queued the build.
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
    if (use.uploads)
      valid(validUploadCpu(use, use.firstUploadMs, true, trace.uploads ? undefined : use), 'uploadCpuMs');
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

function validateSchedule(job, policy, assertField, index) {
  const { schedule, attempts } = job;
  const check = (test, key) => assertField(test, `jobs[${index}].${key}`);
  for (const [i, a] of attempts.entries()) {
    if (i) check(i === 1 && a.path === 'in-thread', `attempts[${i}].path`);
    if (a.path !== 'worker') check(a.workers === 0, `attempts[${i}].workers`);
  }
  if (!schedule && attempts[0]?.path === 'in-thread') {
    check(attempts.length === 1, 'schedule');
    return;
  }
  if (!attempts.length || attempts[0].path === 'sync') {
    check(!schedule, 'schedule');
    return;
  }
  check(
    count(schedule?.active) &&
      schedule.active > 0 &&
      schedule.active <= policy.width &&
      count(schedule.bytes) &&
      schedule.bytes >= jobBufferBytes(job.inputBytes, job.outputBytes) &&
      count(schedule.inFlightBytes) &&
      schedule.inFlightBytes >= schedule.bytes &&
      (schedule.active === 1
        ? schedule.inFlightBytes === schedule.bytes
        : schedule.inFlightBytes <= policy.byteLimit) &&
      typeof schedule.cold === 'boolean' &&
      (!schedule.cold || attempts[0].path === 'worker'),
    'schedule'
  );
  const [first] = attempts;
  if (first.path !== 'worker') return;
  if (['start-failed', 'send-failed'].includes(first.outcome))
    check(first.postedMs === null, 'attempts[0].postedMs');
  if (first.outcome === 'worker-error') check(first.postedMs !== null, 'attempts[0].postedMs');
  if (first.postedMs === null && first.outcome !== 'send-failed') {
    check(schedule.cold, 'schedule.cold');
    check(first.workers < policy.width, 'attempts[0].workers');
  } else check(first.workers > 0 && first.workers <= policy.width, 'attempts[0].workers');
}

// Isolated CLI runs start with an empty pool. A general scene recording can miss other owners.
function validateLiveWorkers({ jobs }, assertField) {
  const observations = [];
  let firstReuse = Infinity;
  for (const [index, job] of jobs.entries()) {
    const a = job.attempts[0];
    if (a?.path !== 'worker') continue;
    const { cold } = job.schedule;
    const lost = a.outcome === 'worker-error' || a.outcome === 'cancelled';
    // A failed send still observed a live worker. A cancelled startup kept its count at dispatch.
    const post = a.postedMs ?? (a.outcome === 'send-failed' ? a.startMs + a.startupMs : null);
    const at = post ?? (a.outcome === 'start-failed' ? a.endMs : a.startMs);
    if (cold && post !== null && !lost) firstReuse = Math.min(firstReuse, job.endedMs);
    const { startMs, endMs, workers } = a;
    observations.push({ index, startMs, endMs, workers, cold, lost, post, at });
  }
  const ticks = Map.groupBy(observations, (row) => row.at);
  let busy = [];
  let upper = 0;
  let acquired = 0;
  const losses = observations.filter((row) => row.lost && row.post !== null);
  for (const [time, batch] of [...ticks].sort(([a], [b]) => a - b)) {
    busy = busy.filter((row) => row.endMs > time);
    const posts = batch.filter((row) => row.post !== null).sort((a, b) => a.workers - b.workers);
    const starts = posts.filter((row) => row.cold);
    const lasting = posts.filter((row) => row.endMs > time);
    const field = (row) => `jobs[${row.index}].attempts[0].workers`;
    // With rounded posts, the smallest counts could have come first, regardless of queue order.
    for (const [i, row] of starts.entries()) assertField(row.workers <= upper + i + 1, field(row));
    for (const [i, row] of lasting.entries()) assertField(row.workers >= busy.length + i + 1, field(row));
    acquired += starts.length;
    const possible = acquired - losses.filter((row) => row.endMs < time).length;
    for (const row of batch) {
      const { workers, cold, index, post, startMs } = row;
      assertField(cold || firstReuse <= startMs, `jobs[${index}].schedule.cold`);
      assertField(
        workers >= busy.length + Number(post !== null) &&
          workers <= Math.min(possible, upper + starts.length),
        field(row)
      );
    }
    // Idle connections can disappear between observations. Only acquisitions raise the count.
    upper = Math.max(...batch.map((row) => row.workers));
    busy.push(...lasting);
  }
}

// Four slots leave at most three optional peers. Distinct indices may have the same cost.
function matchesPeers(optional, extra, reserved) {
  if (extra === 0) return reserved === 0;
  if (extra < 0 || extra > optional.length || reserved < 0) return false;
  if (extra === 1) return optional.some((job) => job.schedule.bytes === reserved);
  const costs = optional.map((job) => job.schedule.bytes).sort((a, b) => a - b);
  function pair(left, target) {
    let right = costs.length - 1;
    while (left < right) {
      const sum = costs[left] + costs[right];
      if (sum === target) return true;
      if (sum < target) left++;
      else right--;
    }
    return false;
  }
  if (extra === 2) return pair(0, reserved);
  return extra === 3 && costs.some((cost, i) => cost !== costs[i - 1] && pair(i + 1, reserved - cost));
}

function validateReservations({ jobs, policy }, assertField) {
  // The slot stays reserved through a local retry. Both endpoints use the page clock.
  const scheduled = jobs.filter((job) => job.schedule);
  const starts = Map.groupBy(scheduled, (job) => job.attempts[0].startMs);
  const bytes = (rows) => rows.reduce((sum, job) => sum + job.schedule.bytes, 0);
  let occupied = [];
  for (const [time, batch] of [...starts].sort(([a], [b]) => a - b)) {
    const held = occupied.filter((job) => job.endedMs > time);
    const ending = occupied.filter((job) => job.endedMs === time);
    const lasting = batch.filter((job) => job.endedMs > time);
    const instant = batch.filter((job) => job.endedMs === time);
    occupied = [...held, ...lasting];
    assertField(occupied.length <= policy.width, 'sample.trace.policy.width');
    assertField(occupied.length < 2 || bytes(occupied) <= policy.byteLimit, 'sample.trace.policy.byteLimit');

    // A rounded end may fall on either side of a dispatch. A whole cancellation may fit in one tick.
    function matches({ schedule }, live, optional) {
      const extra = schedule.active - live.length - 1;
      const reserved = schedule.inFlightBytes - schedule.bytes - bytes(live);
      return matchesPeers(optional, extra, reserved);
    }
    for (const job of instant) {
      const optional = [...ending, ...batch.filter((other) => other !== job)];
      assertField(matches(job, held, optional), `jobs[${jobs.indexOf(job)}].schedule`);
    }

    // At most four slots can span a tick. Try the possible dispatch and release orders for tied marks.
    function possible(live, pending) {
      if (!pending.length) return true;
      return (
        pending.some(
          (job) =>
            matches(job, live, instant) &&
            possible(
              [...live, job],
              pending.filter((other) => other !== job)
            )
        ) ||
        live.some(
          (job) =>
            job.endedMs === time &&
            possible(
              live.filter((other) => other !== job),
              pending
            )
        )
      );
    }
    assertField(possible([...held, ...ending], lasting), `schedule.active/inFlightBytes at ${time} ms`);
  }
}

// Waiting for modules or a worker can overlap another build. Running local code occupies the page.
function validateLocalExecution(jobs, assertField) {
  const spans = [];
  for (const [i, job] of jobs.entries()) {
    for (const [j, a] of job.attempts.entries()) {
      if (a.path !== 'worker' && a.executionMs > 0)
        spans.push({ start: a.executionStartMs, end: a.endMs, i, j });
    }
  }
  let end = 0;
  for (const span of spans.sort((a, b) => a.start - b.start)) {
    assertField(span.start >= end, `jobs[${span.i}].attempts[${span.j}].executionStartMs`);
    end = span.end;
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
  assertField(
    sample.timeOrigin === undefined || trace.timeOrigin === sample.timeOrigin,
    'sample.trace.timeOrigin: a render worker recorded the jobs on its own clock, so record with --render-thread page'
  );
  assertField(ms(trace.startMs) && trace.startMs <= sample.atMs, 'sample.trace.startMs');
  assertField(ms(trace.endMs) && trace.endMs >= sample.atMs, 'sample.trace.endMs');
  assertField(trace.overflow === 0, 'sample.trace.overflow');
  assertField(Array.isArray(trace.jobs), 'sample.trace.jobs');
  if (trace.policy !== undefined) {
    const policy = trace.policy;
    assertField(
      ['auto', 1, 2, 4].includes(policy?.requested) &&
        isDeepStrictEqual(policy, jobPolicy(policy.requested, policy.hardwareConcurrency)),
      'sample.trace.policy'
    );
  }
  const ids = new Set();
  for (const [i, job] of trace.jobs.entries()) {
    validateJob(job, sample, assertField, i);
    if (trace.policy) validateSchedule(job, trace.policy, assertField, i);
    assertField(!ids.has(job.id), `jobs[${i}].id`);
    ids.add(job.id);
  }
  validateFrames(trace.jobs, assertField);
  validateLocalExecution(trace.jobs, assertField);
  if (trace.policy) {
    validateReservations(trace, assertField);
    validateLiveWorkers(trace, assertField);
  }
  const summary = summarizeJobs(trace.jobs);
  for (const [key, value] of Object.entries(summary)) {
    if (key === 'overlapMs' && !trace.policy && trace.summary?.overlapMs === undefined) continue;
    assertField(trace.summary?.[key] === value, `summary.${key}`);
  }
  if (mode === 'events') validateEvents(trace, assertField);
  else assertField(trace.uploads === undefined, 'sample.trace.uploads');
  return trace.jobs;
}
function jobMetrics({ host, jobs, timing, submissions, draws, sample }) {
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
  function peak(key, value) {
    metrics[key] = Math.max(metrics[key] ?? 0, value);
  }
  if (sample?.memory) {
    metrics.rendererCount = sample.memory.rendererCount;
    metrics.peakRendererRssBytes = sample.memory.peakRendererRssBytes;
  }
  if (jobs.length) {
    const first = Math.min(...jobs.map((job) => job.queuedMs));
    metrics.jobElapsedMs = Math.max(...jobs.map((job) => job.endedMs)) - first;
    metrics.jobThroughApplyMs = Math.max(...jobs.map((job) => job.appliedMs ?? job.endedMs)) - first;
  }
  add('jobPeak', summary.peak);
  add('jobOverlapMs', summary.overlapMs);
  add('jobDiscardedMs', summary.discardedMs);
  for (const job of jobs) {
    add('jobQueueMs', job.queueMs);
    const { schedule } = job;
    if (schedule) {
      add('jobScheduledBytes', schedule.bytes);
      peak('jobPeakReservedBytes', schedule.inFlightBytes);
      peak('jobPeakActive', schedule.active);
      const attempt = job.attempts[0];
      if (attempt.path === 'worker') {
        if (schedule.cold) {
          add('jobColdStarts', 1);
          if (attempt.executionStartMs !== null)
            peak('jobColdStartToExecutionMs', attempt.executionStartMs - attempt.startMs);
        } else add('jobWarmQueueMs', job.queueMs);
      }
    }
    for (const a of job.attempts) {
      peak('jobPeakLiveWorkers', a.workers);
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
    if (host === 'web') metrics[key + 'Ms'] = max;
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

/** A thread submits one call at a time, but the page and a render worker submit at the same time. */
function followsOnEachThread(uploads) {
  const ends = new Map();
  return uploads.every(({ thread, atMs, ms: duration }) => {
    const isAfterLast = atMs + 1e-6 >= (ends.get(thread) ?? 0);
    ends.set(thread, atMs + duration);
    return isAfterLast;
  });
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
  assertField(followsOnEachThread(uploads), 'uploads order');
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
  for (const kind of Object.keys(jobBuffers).filter((name) => !isImportStepName(name))) {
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
  if (window.host === 'web' && timing) {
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
      const boundary = total.use.lastUploadAtFrameMs;
      if (boundary != null)
        valid(
          delta.lastUploadMs <= boundary || delta.lastUploadMs >= total.use.frameMs,
          'lastUploadAtFrameMs'
        );
      if (total.frameEnd === window) {
        const end = total.use.lastUploadAtFrameMs;
        valid(
          delta.lastUploadMs === end || (delta.uploads > 1 && delta.lastUploadMs >= total.use.frameMs),
          'lastUploadAtFrameMs'
        );
        total.frameEnd = null;
      }
      valid(validUploadCpu(delta, start, !total.window, total.use), 'uploadCpuMs');
      total.window = window;
      total.uploads += delta.uploads;
      total.bytes += delta.uploadBytes;
      total.cpu += delta.uploadCpuMs;
      total.end = delta.lastUploadMs;
      window.submissions.push({
        ...delta,
        firstUploadMs: start,
        lastUploadAtFrameMs: boundary,
        frameMs: total.use.frameMs,
      });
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

function validateCompactUploads(submissions, assertField, field) {
  const ranges = submissions
    .filter((call) => call.uploads)
    .map((use) => ({
      use,
      start: use.uploads === 1 ? use.lastUploadMs - use.uploadCpuMs : use.firstUploadMs,
      single: use.uploads === 1,
      end: use.lastUploadMs,
      cpu: use.uploadCpuMs,
    }))
    .sort((a, b) => a.start - b.start);
  // Disjoint groups cannot borrow each other's time.
  for (let first = 0; first < ranges.length;) {
    let end = ranges[first].end;
    let next = first + 1;
    while (next < ranges.length && ranges[next].start < end) end = Math.max(end, ranges[next++].end);
    if (next > first + 1) checkUploadGroup(ranges.slice(first, next), assertField, field);
    first = next;
  }
}

function uploadIntervals({ start, end, use }) {
  const before = use.lastUploadAtFrameMs;
  if (before == null) return [[start, end]];
  return [
    [start, Math.min(end, before)],
    [Math.max(start, use.frameMs), end],
  ].filter(([a, b]) => a < b);
}

function checkUploadGroup(ranges, assertField, field) {
  ranges.sort((a, b) => a.end - b.end || b.cpu - a.cpu);
  let lastEnd = 0;
  for (const { start, end, single } of ranges) {
    // At a shared end time the positive-duration call precedes any rounded zeroes.
    if (single) {
      assertField(start >= lastEnd - 1e-6, field);
      lastEnd = end;
    }
  }
  if (ranges.every((range) => range.single)) return;
  const active = ranges.filter((range) => range.cpu > 0);
  if (active.length > 1) assertField(unplacedUploadTime(active) <= 1e-6, field);
}

// Split only at observed boundaries. Each slice can supply its duration once across all eligible batches.
function unplacedUploadTime(ranges) {
  const intervals = ranges.map(uploadIntervals);
  const times = [...new Set(intervals.flat(2))].sort((a, b) => a - b);
  if (times.length < 2) return ranges.reduce((sum, range) => sum + range.cpu, 0);
  const slices = times.length - 1;
  const index = new Map(times.map((time, i) => [time, i + slices]));
  const firstBatch = 2 * slices;
  const sink = firstBatch + ranges.length;
  const graph = Array.from({ length: sink + 1 }, () => []);
  function link(from, to, capacity = Infinity) {
    const reverse = { to: from, capacity: 0 };
    const edge = { to, capacity, reverse };
    reverse.reverse = edge;
    graph[from].push(edge);
    graph[to].push(reverse);
  }

  // A segment tree connects a batch to a whole interval in logarithmic space.
  for (let i = 1; i < slices; i++) {
    link(i, i * 2);
    link(i, i * 2 + 1);
  }
  for (let i = 0; i < slices; i++) link(i + slices, sink, times[i + 1] - times[i]);
  for (const [i, batch] of intervals.entries()) {
    const node = firstBatch + i;
    link(0, node, ranges[i].cpu);
    for (const [start, end] of batch) {
      let left = index.get(start);
      let right = index.get(end);
      while (left < right) {
        if (left % 2) link(node, left++);
        if (right % 2) link(node, --right);
        left /= 2;
        right /= 2;
      }
    }
  }
  return remainingCapacity(graph, sink);
}

// Dinic's reverse edges let a flexible batch give up just enough of a slice to satisfy a narrower one.
function remainingCapacity(graph, sink) {
  const level = new Int32Array(graph.length);
  const next = new Int32Array(graph.length);
  function push(node, limit) {
    if (node === sink) return limit;
    for (; next[node] < graph[node].length; next[node]++) {
      const edge = graph[node][next[node]];
      if (!edge.capacity || level[edge.to] !== level[node] + 1) continue;
      const sent = push(edge.to, Math.min(limit, edge.capacity));
      if (sent > 0) {
        edge.capacity -= sent;
        edge.reverse.capacity += sent;
        return sent;
      }
    }
    return 0;
  }

  for (;;) {
    level.fill(-1);
    level[0] = 0;
    const queue = [0];
    for (const node of queue) {
      for (const { to, capacity } of graph[node]) {
        if (capacity && level[to] === -1) {
          level[to] = level[node] + 1;
          queue.push(to);
        }
      }
    }
    if (level[sink] === -1) return graph[0].reduce((sum, edge) => sum + edge.capacity, 0);
    next.fill(0);
    while (push(0, Infinity)) continue;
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
    for (const { i, submissions } of windows)
      validateCompactUploads(submissions, assertField, `samples[${i}].submissions overlap`);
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
  if (sample.trace?.policy) run.coverage.policy = sample.trace.policy;
  for (const row of samples ?? [sample]) {
    if (row?.memory !== undefined && row.memory !== null)
      assertField(
        count(row.memory.rendererCount) &&
          row.memory.rendererCount > 0 &&
          count(row.memory.peakRendererRssBytes) &&
          row.memory.peakRendererRssBytes > 0,
        'sample.memory'
      );
  }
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
    if (mode === 'jobs') validateCompactUploads(uses, assertField, 'sample.submissions overlap');
    return [
      { host, row, jobs, sample, submissions: uses, draws: uses.filter((use) => use.frameMs !== null) },
    ];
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
      const otherHost =
        host === 'web'
          ? ['roundTripMs', 'writeToMessage', 'writeToReady']
          : ['screenshotMs', 'statusClearMs'];
      for (const key of otherHost) assertField(timing[key] === undefined, `edits[${i - 1}].timing.${key}`);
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
      host,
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
          (isImportStepName(job.kind) ||
            job.deliveries.some((use) => use.requestedMs >= begin && use.requestedMs <= s.atMs)),
        `samples[${i}].jobIds window`
      );
      checkCapture(window, job.appliedMs ?? job.applyStartMs ?? job.endedMs, assertField);
      if (host === 'vscode' && timing) {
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
  const jobs = reports.every((report) => report.profile.mode !== 'off');
  if (jobs && runs.every((run) => run.coverage.policy))
    for (const run of runs) run.setup.profile.hardwareConcurrency = run.coverage.policy.hardwareConcurrency;
  for (let i = 0; i < windows[0].length; i++) {
    const all = windows.map((list) => list[i]);
    const missing = all.findIndex((entry) => !entry);
    if (missing !== -1)
      throw new Error(`Report ${missing + 1} used a different workload (missing sample ${i})`);
    if (all.every(({ host, timing }) => host === 'web' && ms(timing?.statusClearMs))) {
      for (const { row, timing } of all) {
        row.metrics.writeToStatusClearMs = timing.statusClearMs;
        if (timing.writeOffsetsMs.length > 1)
          row.metrics.lastWriteToStatusClearMs = timing.statusClearMs - timing.writeOffsetsMs.at(-1);
      }
    }
    if (!jobs) continue;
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
