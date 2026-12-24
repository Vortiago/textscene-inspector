import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { hash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jobPolicy } from '../../packages/textscene-core/src/workers/jobPolicy.ts';
import { measurePool } from './pool.mjs';
import { editPlan } from './editPlan.mjs';
import { JobRecorder } from '../../packages/textscene-core/src/r3f/frameProfile/jobRecorder.ts';
import {
  jobScene,
  noiseSheet,
} from '../../packages/textscene-core/src/r3f/frameProfile/jobRecorder.testkit.ts';
import { summarizeJobs } from '../../packages/textscene-core/src/r3f/frameProfile/jobSummary.ts';
import { generateLods } from '../../packages/textscene-core/src/godot/import/generateLods.ts';
import { runImportStep, setJobRecorder } from '../../packages/textscene-core/src/scene/jobStore.ts';
import { compareReports } from './compare.mjs';

const digest = (digit) => String(digit).repeat(64);
const size = { width: 63, height: 51 };
const build = { cpu: 'cpu', node: '24', bundleSha256: digest(1) };
const probe = { sent: 0, replies: 0, errorReplies: 0, sendFailures: 0 };
const coldStart = () => ({ bytes: 11, inFlightBytes: 11, active: 1, cold: true });

function sample(mode = 'events', empty = false, reupload = false) {
  let now = 2;
  const recorder = new JobRecorder(() => 2, { timeOrigin: 500, now: () => now });
  if (!empty) {
    now = 10;
    const trace = recorder.create('noise-texture-2d', {});
    const view = recorder.view();
    const use = recorder.request(trace, view.id, 2, 10);
    now = 13;
    trace.record.queueDepth = 0;
    trace.record.schedule = coldStart();
    trace.start('worker', 1);
    now = 14;
    trace.post();
    now = 26;
    trace.finish(
      'success',
      { levels: [{ data: new Uint8Array(4) }] },
      { timeOrigin: 504, startMs: 12, executionMs: 8, transferredBytes: 4 }
    );
    now = 30;
    trace.apply(() => {
      now = 32;
    });
    use.deliveredMs = 34;
    recorder.upload(trace.record.id, use, 4, 35, 36);
    view.begin(7);
    view.sample(use);
    now = 40;
    view.drawn(2);
    if (reupload) recorder.upload(trace.record.id, use, 4, 50, 51);
  }
  now = 55;
  return jobSample(mode, recorder, now);
}

function jobSample(mode, recorder, atMs) {
  return {
    revision: 2,
    atMs,
    gpu: 'adapter',
    trace: mode === 'off' ? null : recorder.snapshot(mode === 'events'),
  };
}

function opening(mode = 'events', empty = false) {
  const replies = empty ? 0 : 1;
  const work = {
    longTasks: [],
    workers: replies,
    replies,
    replyTimes: empty ? [] : [26],
    statusAttached: empty ? [] : [1],
    statusDetached: empty ? [] : [49],
    jobs: {
      'noise-texture-2d': { ...probe, sent: replies, replies },
      'noise-texture-3d': probe,
      'occluder-bvh': probe,
      'padded-atlas': probe,
    },
  };
  return {
    fixture: 'a.tscn',
    browser: '100',
    viewport: size,
    canvas: size,
    device: { renderer: 'adapter' },
    sha256: digest(4),
    uploads: empty ? [] : [{ bytes: 4, atMs: 35, ms: 1 }],
    knownBytes: empty ? 0 : 4,
    largestBytes: empty ? 0 : 4,
    unknownCalls: 0,
    textureWork: work,
    profile: {
      ...build,
      version: 1,
      host: 'web',
      mode,
      workloadSha256: digest(2),
      sample: sample(mode, empty),
    },
  };
}

async function sharedOpening(
  mode,
  removeOwner,
  reuploads = 0,
  { restore = false, atlas, direct = true } = {}
) {
  const report = opening(mode);
  let now = 1;
  let revision = 1;
  const recorder = new JobRecorder(() => revision, { timeOrigin: 500, now: () => now });
  const view = recorder.view();
  now = 10;
  const trace = view.create('noise-texture-2d', {});
  const first = view.interest();
  first.start(trace);
  trace.record.queueDepth = 0;
  trace.record.schedule = coldStart();
  trace.start('worker', 1);
  trace.post();
  now = 15;
  revision++;
  const second = view.interest();
  second.start(trace);
  const data = new Uint8Array(4);
  const texture = { image: { data }, mipmaps: [] };
  now = 26;
  trace.finish(
    'success',
    { levels: [{ data }] },
    { timeOrigin: 504, startMs: 12, executionMs: 8, transferredBytes: 4 }
  );
  trace.apply(() => texture);
  first.delivered(texture);
  second.delivered(texture);
  const left = view.hold(texture);
  let right = view.hold(texture);
  first.release();
  second.release();
  await Promise.resolve();
  let owner = direct && view.upload(data.buffer, 4, 35, 36);
  if (atlas === 'padded-atlas') {
    now = 29;
    const output = { image: { data: new Uint8Array(64) }, mipmaps: [] };
    const padded = view.create('padded-atlas', { pixels: texture.image }, texture);
    const interest = view.interest();
    interest.start(padded);
    padded.start('in-thread', 0);
    padded.execute();
    now = 31;
    padded.finish('success', output.image);
    padded.apply(() => output);
    interest.delivered(output);
    owner = view.upload(output.image.data.buffer, 64, 35, 36);
    report.uploads[0].bytes = report.knownBytes = report.largestBytes = 64;
  }
  now = 38;
  if (removeOwner) left();
  if (restore) right();
  await Promise.resolve();
  if (restore) {
    now = 39;
    right = view.hold(texture);
  }
  view.begin(7);
  if (atlas && atlas !== 'padded-atlas') view.sample(view.atlasSource(data.buffer), atlas);
  else view.sample(owner);
  now = 40;
  view.drawn(revision);
  for (let i = 0; i < reuploads; i++) {
    now = 50 + i;
    view.upload(data.buffer, 4, now, now + 1);
    report.uploads.push({ bytes: 4, atMs: now, ms: 1 });
    report.knownBytes += 4;
  }
  if (!removeOwner) left();
  right();
  await Promise.resolve();
  now = 55;
  report.profile.sample.trace = recorder.snapshot(mode === 'events');
  return report;
}

function edits(mode = 'events', last = sample(mode)) {
  const frames = [
    { ...size, revision: 2, atMs: 5, rgbaSha256: digest(3) },
    { ...size, revision: 2, atMs: 55, rgbaSha256: digest(4) },
  ];
  const fresh = [{ ...frames[1], revision: 1 }];
  if (last.trace) {
    frames[0].jobIds = [];
    frames[1].jobIds = last.trace.jobs.map((job) => job.id);
  }
  return {
    ...build,
    passed: true,
    viewport: size,
    browser: '100',
    replaySha256: digest(7),
    edits: [
      {
        label: 'burst',
        ...size,
        timing: { startMs: 7, writeOffsetsMs: [0, 2], applyMs: [1, 1], screenshotMs: 45 },
        sha256: { before: digest(6), after: digest(8), contents: digest(9) },
        freshDiffPixels: 0,
      },
    ],
    profile: { version: 1, host: 'web', mode, sample: last, samples: frames, fresh },
  };
}

function meshEdit(mode, { partialTriangle = false, texture = false } = {}) {
  const { scene, view } = jobScene();
  let now = 2;
  const recorder = new JobRecorder(() => 2, { timeOrigin: 500, now: () => now });
  const surface = {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    indices: new Uint32Array(partialTriangle ? [0, 1] : [0, 1, 2]),
    isDeformable: false,
  };
  setJobRecorder(scene, recorder);
  try {
    now = 12;
    const run = () =>
      runImportStep('mesh-lods', { surface, normalMergeAngle: 60 }, (input) => {
        now = 24;
        return generateLods(input.surface, input.normalMergeAngle);
      });
    if (partialTriangle) expect(run).toThrow();
    else run();
    if (texture) {
      const jobs = view();
      const { sheet, drop } = noiseSheet(jobs);
      onTestFinished(drop);
      const pixels = sheet.image.data;
      const owner = jobs.upload(pixels.buffer, pixels.byteLength, now, now + 1);
      now = 34;
      jobs.begin(1);
      jobs.sample(owner);
      jobs.drawn(2);
    }
  } finally {
    setJobRecorder(scene);
  }
  now = 55;
  return edits(mode, jobSample(mode, recorder, now));
}

function editMetrics(report) {
  const { results } = compareReports([report, structuredClone(report)]);
  return Object.fromEntries(
    results.filter((row) => row.label === report.edits[0].label).map((row) => [row.metric, row.before])
  );
}

function desktop(report, received = 3) {
  report.profile.host = 'vscode';
  report.vscodeBuild = '1.150';
  report.extensionSha256 = digest(2);
  for (const edit of report.edits) {
    const { startMs, writeOffsetsMs, screenshotMs } = edit.timing;
    const ready = screenshotMs - 10;
    const roundTripMs = 4;
    const interval = (maxMs) => ({ minMs: Math.max(0, maxMs - roundTripMs), maxMs });
    Object.assign(edit, {
      changed: true,
      stable: true,
      captureState: 'ready',
      timing: {
        startMs,
        roundTripMs,
        writeMs: 1,
        ...(writeOffsetsMs.length > 1 && { writeOffsetsMs }),
        writeToMessage: interval(received),
        writeToReady: interval(ready),
        messageToReadyMs: ready - received,
        updateSpanMs: 0,
        sceneUpdates: 0,
        resourceUpdates: 1,
        updatedFiles: 1,
        resourceRequests: 1,
        requestedFiles: 1,
        changedFileRequests: 1,
        updatesWhileLoading: 0,
      },
    });
  }
  return report;
}

function concurrentJob(trace) {
  trace.policy = jobPolicy(2, 8);
  const second = structuredClone(trace.jobs[0]);
  second.id++;
  Object.assign(second.schedule, { active: 2, inFlightBytes: 22 });
  second.attempts[0].workers = 2;
  trace.jobs.push(second);
  return second;
}

function sameFrame(mode) {
  const report = edits(mode);
  const { sample, samples } = report.profile;
  const { trace } = sample;
  const second = concurrentJob(trace);
  Object.assign(second.deliveries[0], { firstUploadMs: 36, lastUploadMs: 37 });
  trace.summary = summarizeJobs(trace.jobs);
  sample.revision = trace.revision = samples[1].revision = 3;
  samples[1].jobIds.push(second.id);
  if (mode === 'events') trace.uploads.push({ ...trace.uploads[0], job: second.id, atMs: 36 });
  else {
    samples[0].submissions = [];
    samples[1].submissions = trace.jobs.map(({ id, deliveries }) => {
      const { uploads, uploadCpuMs, uploadBytes, lastUploadMs } = deliveries[0];
      return { job: id, delivery: 0, uploads, uploadCpuMs, uploadBytes, lastUploadMs };
    });
  }
  return report;
}

function refilter(mode, hidden = true) {
  const report = edits(mode);
  const { sample, samples, fresh } = report.profile;
  const { trace } = sample;
  const job = trace?.jobs[0];
  samples[0].atMs = 45;
  Object.assign(samples[1], { atMs: 90, revision: 3 });
  samples.push({ ...size, revision: 4, atMs: 140, rgbaSha256: digest(5) });
  fresh.push({ ...samples[2], revision: 1 });
  Object.assign(sample, { atMs: 140, revision: 4 });
  const step = report.edits[0];
  step.label = 'show';
  step.timing = { startMs: 50, writeOffsetsMs: [0], applyMs: [1], screenshotMs: 35 };
  report.edits.push({
    ...step,
    label: 'sampler',
    timing: { ...step.timing, startMs: 100 },
    sha256: { before: digest(8), after: digest(0), contents: digest(1) },
  });
  if (!job) return report;
  const use = job.deliveries[0];
  const firstUploadMs = hidden ? 65 : 35;
  const uploads = hidden ? 18 : 27;
  Object.assign(use, {
    firstUploadMs,
    uploads,
    uploadBytes: uploads * 4,
    uploadCpuMs: uploads / 8,
    frameMs: firstUploadMs + 5,
    frameRevision: hidden ? 3 : 2,
    lastUploadMs: 116.125,
    lastUploadAtFrameMs: firstUploadMs + 1.125,
  });
  Object.assign(trace, { revision: 4, endMs: 140, summary: summarizeJobs(trace.jobs) });
  if (trace.uploads) trace.uploads.length = 0;
  for (const [i, start] of [35, 65, 115].entries()) {
    const s = samples[i];
    s.jobIds = i ? [] : [job.id];
    if (mode === 'jobs') s.submissions = [];
    if (!i && hidden) continue;
    if (mode === 'jobs')
      s.submissions.push({
        job: job.id,
        delivery: 0,
        uploads: 9,
        uploadBytes: 36,
        uploadCpuMs: 1.125,
        lastUploadMs: start + 1.125,
      });
    else
      for (let n = 0; n < 9; n++)
        trace.uploads.push({
          job: job.id,
          view: use.view,
          delivery: 0,
          revision: 2,
          atMs: start + n / 8,
          bytes: 4,
          cpuMs: 1 / 8,
        });
  }
  return report;
}

function localAttempt(path, outcome, execute = 10.1, end = 24) {
  const report = edits('jobs');
  let now = 2;
  const recorder = new JobRecorder(() => 2, { timeOrigin: 500, now: () => now });
  now = 10;
  const job = recorder.create('noise-texture-3d', {});
  const use = recorder.request(job, recorder.view().id, 2, 10);
  if (path !== 'sync') {
    job.record.queueDepth = 0;
    job.record.schedule = { bytes: 4, inFlightBytes: 4, active: 1, cold: path === 'retry' };
  }
  if (path === 'retry') {
    job.start('worker', 0);
    job.retry('start-failed');
  }
  job.start(path === 'retry' ? 'in-thread' : path, 0);
  now = execute;
  if (outcome !== 'load') job.execute();
  now = end;
  if (outcome === 'success') {
    job.finish('success', { texels: new Uint8Array(4) });
    job.apply(() => {});
    use.deliveredMs = now;
  } else job.finish('failed');
  now = 55;
  report.profile.samples[1].jobIds = [job.record.id];
  report.profile.sample.trace = recorder.snapshot();
  return report;
}

function cancelledJobs(rows, policy = jobPolicy(2, 8)) {
  const report = edits('jobs');
  let now = 2;
  const recorder = new JobRecorder(() => 2, { timeOrigin: 500, now: () => now });
  for (const row of rows) {
    const { start, end, retry, bytes = 11, active = 1, inFlightBytes = bytes } = row;
    const { cold = true, posted, workers = 0, reason = 'start-failed' } = row;
    now = 10;
    const trace = recorder.create('noise-texture-2d', {});
    recorder.request(trace, recorder.view().id, 2, now);
    if (start !== undefined) {
      now = start;
      trace.record.queueDepth = 0;
      trace.record.schedule = { bytes, inFlightBytes, active, cold };
      trace.start('worker', workers);
      if (posted !== undefined) {
        now = posted;
        trace.post();
      }
      if (retry !== undefined) {
        now = retry;
        trace.retry(reason);
        trace.start('in-thread', 0);
      }
    }
    now = end;
    trace.finish('cancelled');
  }
  now = 55;
  const trace = recorder.snapshot();
  trace.policy = policy;
  report.profile.samples[1].jobIds = trace.jobs.map((job) => job.id);
  report.profile.sample.trace = trace;
  return report;
}

describe('versioned job report comparison', () => {
  it.each(['events', 'jobs'])(
    'counts synchronous imports in their edit without texture stages in %s',
    (mode) => {
      for (const report of [meshEdit(mode), desktop(meshEdit(mode))]) {
        const edit = editMetrics(report);
        expect(edit).toMatchObject({ jobCount: 1, jobExecutionMs: 12, jobUploads: 0 });
        expect(edit.jobApplicationMs).toBeUndefined();
        expect(edit.slowestJobToFrameMs).toBeUndefined();
      }
    }
  );

  it('counts a failed import without requiring a result to apply', () => {
    const report = desktop(meshEdit('events', { partialTriangle: true }));
    expect(editMetrics(report)).toMatchObject({ jobCount: 1, jobFailed: 1, jobExecutionMs: 12 });
    report.profile.sample.trace.jobs[0].outputBytes = 0;
    expect(() => compareReports([report, report])).toThrow(/outputBytes/);
  });

  it('rejects an import that started before VS Code received the edit', () => {
    const report = desktop(meshEdit('events'));
    expect(() => compareReports([report, desktop(meshEdit('events'), 6)])).toThrow(/jobIds window/);
  });

  it.each([
    ['attempts', (job) => (job.attempts[0].path = 'in-thread')],
    ['queueDepth', (job) => (job.queueDepth = 0)],
    ['schedule', (job) => (job.schedule = coldStart())],
    ['staleReplies', (job) => (job.staleReplies = 1)],
    ['applyStartMs', (job) => (job.applyStartMs = job.endedMs)],
    ['appliedMs', (job) => (job.appliedMs = job.endedMs)],
    ['deliveries', (job) => (job.deliveries = edits().profile.sample.trace.jobs[0].deliveries)],
  ])('rejects invalid %s on a synchronous import', (field, change) => {
    const report = meshEdit('events');
    if (field === 'schedule') delete report.profile.sample.trace.policy;
    change(report.profile.sample.trace.jobs[0]);
    expect(() => compareReports([report, report])).toThrow(field);
  });

  it('still requires texture application and delivery when the same save imports a mesh', () => {
    const report = meshEdit('events', { texture: true });
    expect(editMetrics(report)).toMatchObject({ jobCount: 2, jobUploads: 1, slowestJobToFrameMs: 10 });
    const build = report.profile.sample.trace.jobs.find((job) => job.kind === 'noise-texture-2d');
    build.deliveries = [];
    expect(() => compareReports([report, report])).toThrow(/deliveries/);
    build.applyStartMs = build.appliedMs = null;
    expect(() => compareReports([report, report])).toThrow(/applyStartMs/);
  });

  it('requires a request before dispatch in isolated recordings', () => {
    const bad = opening();
    const use = bad.profile.sample.trace.jobs[0].deliveries[0];
    use.requestedMs = use.deliveredMs;
    expect(() => compareReports([opening(), bad])).toThrow(/recording 2.*requestedMs/);
  });

  it.each(['web', 'vscode'])('accounts for the entire unposted %s startup except a failed send', (host) => {
    for (const row of [
      { start: 12, end: 27 },
      { start: 12, retry: 22, end: 27 },
      { start: 12, posted: 16, workers: 1, end: 27 },
      { start: 12, posted: 16, retry: 22, reason: 'send-failed', workers: 1, end: 27 },
    ]) {
      const report = cancelledJobs([row]);
      if (host === 'vscode') desktop(report);
      expect(compareReports([report, report]).pairs).toBe(1);
      const bad = structuredClone(report);
      const first = bad.profile.sample.trace.jobs[0].attempts[0];
      expect(first.startupMs).toBe((row.posted ?? row.retry ?? row.end) - row.start);
      if (row.posted) continue;
      first.startupMs = 0;
      expect(() => compareReports([report, bad])).toThrow(/recording 2.*startupMs/);
    }
  });

  it.each(['web', 'vscode'])(
    'serialises %s local execution across waits, retries and synchronous builds',
    (host) => {
      const pair = (path, start, end) => {
        const report = path === 'worker' ? edits('jobs') : localAttempt(path, 'success', start);
        if (host === 'vscode') desktop(report);
        const { sample, samples } = report.profile;
        const { trace } = sample;
        const other = localAttempt(
          path === 'in-thread' ? path : 'sync',
          'success',
          path === 'worker' ? 16 : 10.1,
          end
        );
        const second = other.profile.sample.trace.jobs[0];
        trace.policy = jobPolicy(2, 8);
        if (path === 'in-thread') {
          second.queueDepth = 1;
          Object.assign(second.schedule, { active: 2, inFlightBytes: 8 });
        }
        trace.jobs.push(second);
        samples[1].jobIds.push(second.id);
        trace.summary = summarizeJobs(trace.jobs);
        return report;
      };
      const worker = pair('worker', 16, 24);
      expect(compareReports([worker, worker]).pairs).toBe(1);
      for (const path of ['sync', 'in-thread', 'retry']) {
        const adjacent = pair(path, 16, 16);
        expect(compareReports([adjacent, pair(path, 24, 24)]).pairs).toBe(1);
        expect(() => compareReports([adjacent, pair(path, 10.1, 24)])).toThrow(
          /recording 2.*executionStartMs/
        );
        expect(() => compareReports([adjacent, pair(path, 15.99, 16)])).toThrow(
          /recording 2.*executionStartMs/
        );
      }
    }
  );

  it.each(['events', 'jobs'])('attributes the remaining holder’s later submissions on %s', async (mode) => {
    for (const calls of [1, 3]) {
      const report = await sharedOpening(mode, true, calls);
      const { sample } = report.profile;
      const job = sample.trace.jobs[0];
      const held = job.deliveries[1];
      expect(held).toMatchObject({
        uploadDelivery: 0,
        frameMs: 40,
        lastUploadAtFrameMs: null,
        firstUploadMs: 50,
        lastUploadMs: 50 + calls,
      });
      const result = compareReports([report, structuredClone(report)]);
      expect(result.results.find((r) => r.metric === 'jobUploads').before).toBe(1 + calls);
      const replay = edits(mode);
      replay.profile.sample = sample;
      const [opening, save] = replay.profile.samples;
      Object.assign(opening, { atMs: 42, jobIds: [job.id] });
      save.jobIds = [];
      replay.edits[0].timing = { startMs: 43, writeOffsetsMs: [0], applyMs: [1], screenshotMs: 10 };
      if (mode === 'jobs') {
        for (const [delivery, row] of [opening, save].entries()) {
          const { uploads, uploadBytes, uploadCpuMs, lastUploadMs } = job.deliveries[delivery];
          row.submissions = [{ job: job.id, delivery, uploads, uploadBytes, uploadCpuMs, lastUploadMs }];
        }
      }
      const { results } = compareReports([replay, structuredClone(replay)]);
      const metrics = (label) =>
        Object.fromEntries(results.filter((r) => r.label === label).map((r) => [r.metric, r.before]));
      expect(metrics('Opening')).toMatchObject({ jobUploads: 1, openingLastJobFrameMs: 40 });
      expect(metrics('burst')).toMatchObject({
        jobCount: 0,
        jobUploads: calls,
        jobUploadBytes: 4 * calls,
        jobUploadCpuMs: calls,
      });
      expect(metrics('burst').writeToFirstJobFrameMs).toBeUndefined();
      held.firstUploadMs = 39.5;
      held.lastUploadMs = held.firstUploadMs + calls;
      expect(() => compareReports([report, report])).toThrow(/lastUploadAtFrameMs/);
    }
  });

  it.each(['events', 'jobs'])('pairs a padded output with only its own input frame in %s', async (mode) => {
    const report = await sharedOpening(mode, true, 1, {
      restore: true,
      atlas: 'padded-atlas',
      direct: false,
    });
    const { sample } = report.profile;
    const [noise, padded] = sample.trace.jobs;
    const returned = noise.deliveries[2];
    expect(returned).toMatchObject({
      frameSource: 'padded-atlas',
      frameJob: padded.id,
      uploads: 1,
      lastUploadAtFrameMs: null,
    });
    const { results } = compareReports([report, structuredClone(report)]);
    expect(Object.fromEntries(results.map((r) => [r.metric, r.before]))).toMatchObject({
      jobUploads: 2,
      jobUploadBytes: 68,
      openingFirstJobFrameMs: 40,
      jobDiscarded: 0,
    });
    for (const host of ['web', 'vscode']) {
      const replay = edits(mode);
      replay.profile.sample = sample;
      replay.profile.samples[0].revision = 1;
      replay.profile.samples[1].jobIds = [noise.id, padded.id];
      if (host === 'vscode') desktop(replay);
      expect(compareReports([replay, structuredClone(replay)]).pairs).toBe(1);
    }
    for (const broken of [
      { frameJob: undefined },
      { frameJob: noise.id },
      { frameJob: padded.id + 1 },
      { frameJob: String(padded.id) },
      { firstFrame: 8 },
      { frameMs: 41 },
      { view: returned.view + 1 },
      { frameSource: 'light-atlas' },
    ]) {
      const bad = structuredClone(report);
      Object.assign(bad.profile.sample.trace.jobs[0].deliveries[2], broken);
      expect(() => compareReports([report, bad])).toThrow(/recording 2.*frameJob/);
    }
    const forged = structuredClone(noise);
    forged.id = padded.id + 1;
    sample.trace.jobs.push(forged);
    expect(() => compareReports([report, report])).toThrow(/frameJob/);
  });

  it.each(
    ['events', 'jobs'].flatMap((mode) =>
      ['light-atlas', 'decal-atlas', 'projector-atlas', 'area-light-atlas'].map((source) => [mode, source])
    )
  )('keeps %s first frames separate from shared %s bytes', async (mode, source) => {
    for (const direct of [false, true]) {
      for (const later of [0, 1]) {
        const report = await sharedOpening(mode, true, later, { restore: true, atlas: source, direct });
        const { sample } = report.profile;
        const job = sample.trace.jobs[0];
        const returned = job.deliveries[2];
        expect(returned).toMatchObject({ frameSource: source, frameMs: 40, uploads: later });
        expect(returned.uploadDelivery).toBe(direct ? 0 : undefined);
        if (later) expect(returned.lastUploadAtFrameMs).toBeNull();
        const { results } = compareReports([report, structuredClone(report)]);
        const metrics = Object.fromEntries(results.map((r) => [r.metric, r.before]));
        expect(metrics).toMatchObject({
          jobUploads: Number(direct) + later,
          jobUploadBytes: (Number(direct) + later) * 4,
          openingFirstJobFrameMs: 40,
          jobDiscarded: 0,
        });
        const replay = edits(mode);
        replay.profile.sample = sample;
        Object.assign(replay.profile.samples[0], { atMs: 38, jobIds: [job.id] });
        replay.profile.samples[1].jobIds = [];
        replay.edits[0].timing = { startMs: 39, writeOffsetsMs: [0], applyMs: [1], screenshotMs: 13 };
        const saved = compareReports([replay, structuredClone(replay)]).results;
        expect(saved.find((r) => r.metric === 'writeToFirstJobFrameMs').before).toBe(1);
        expect(saved.find((r) => r.metric === 'jobUploads' && r.label === 'burst').before).toBe(later);
        returned.frameSource = 'anything';
        expect(() => compareReports([report, report])).toThrow(/frameSource/);
        if (!direct && !later) {
          delete returned.frameSource;
          expect(() => compareReports([report, report])).toThrow(/firstFrame/);
          returned.frameSource = source;
          job.kind = 'noise-texture-3d';
          expect(() => compareReports([report, report])).toThrow(/frameSource/);
          job.kind = 'noise-texture-2d';
          returned.firstFrame = null;
          expect(() => compareReports([report, report])).toThrow(/frameSource/);
        }
      }
    }
  });

  it.each(['events', 'jobs'])('separates a resident draw from the original %s upload', async (mode) => {
    for (const later of [0, 1]) {
      const report = await sharedOpening(mode, true, later, { restore: true });
      const { sample } = report.profile;
      const job = sample.trace.jobs[0];
      const [owner, unused, returned] = job.deliveries;
      expect(owner).toMatchObject({ staleMs: 38, firstFrame: null, uploads: 1 });
      expect(unused).toMatchObject({ staleMs: 38, firstFrame: null, uploads: 0 });
      expect(returned).toMatchObject({ requestedMs: 39, uploads: later, uploadDelivery: 0, frameMs: 40 });
      expect(compareReports([report, structuredClone(report)]).pairs).toBe(1);
      const replay = edits(mode);
      replay.profile.sample = sample;
      const [open, save] = replay.profile.samples;
      Object.assign(open, { atMs: 38, jobIds: [job.id] });
      save.jobIds = [];
      replay.edits[0].timing = { startMs: 39, writeOffsetsMs: [0], applyMs: [1], screenshotMs: 13 };
      if (mode === 'jobs') {
        const delta = ({ index: delivery, uploads, uploadBytes, uploadCpuMs, lastUploadMs }) => ({
          job: job.id,
          delivery,
          uploads,
          uploadBytes,
          uploadCpuMs,
          lastUploadMs,
        });
        open.submissions = [delta(owner)];
        save.submissions = later ? [delta(returned)] : [];
      }
      const { results } = compareReports([replay, structuredClone(replay)]);
      const metrics = (label) =>
        Object.fromEntries(results.filter((r) => r.label === label).map((r) => [r.metric, r.before]));
      expect(metrics('Opening')).toMatchObject({ jobUploads: 1, jobStale: 2, jobDiscarded: 0 });
      expect(metrics('Opening').openingFirstJobFrameMs).toBeUndefined();
      expect(metrics('burst')).toMatchObject({
        jobCount: 0,
        jobUploads: later,
        jobUploadBytes: later * 4,
        writeToFirstJobFrameMs: 1,
        slowestJobToFrameMs: 1,
      });
      for (const invalid of [{ uploadDelivery: 1 }, { uploadDelivery: 2 }, { view: returned.view + 1 }]) {
        const bad = structuredClone(report);
        Object.assign(bad.profile.sample.trace.jobs[0].deliveries[2], invalid);
        expect(() => compareReports([report, bad])).toThrow(/recording 2.*uploadDelivery/);
      }
    }
  });

  it.each(['events', 'jobs'])(
    'counts a shared submission once in %s and checks the frame owner',
    async (mode) => {
      for (const removed of [false, true]) {
        const report = await sharedOpening(mode, removed);
        const other = structuredClone(report);
        const { results } = compareReports([report, other]);
        const metrics = Object.fromEntries(results.map((row) => [row.metric, row.before]));
        expect(metrics).toMatchObject({
          jobCount: 1,
          jobAttempts: 1,
          jobUploads: 1,
          jobUploadBytes: 4,
          jobStale: Number(removed),
          jobDiscarded: 0,
          slowestJobToFrameMs: removed ? 25 : 30,
        });
        const [owner, joined] = other.profile.sample.trace.jobs[0].deliveries;
        expect(joined).toMatchObject({ revision: 2, uploads: 0, uploadDelivery: 0, firstFrame: 7 });
        joined.view++;
        expect(() => compareReports([report, other])).toThrow(/recording 2.*uploadDelivery/);
        joined.view--;
        joined.uploadDelivery = 1;
        expect(() => compareReports([report, other])).toThrow(/recording 2.*uploadDelivery/);
        joined.uploadDelivery = 0;
        if (removed) joined.deliveredMs = owner.staleMs + 1;
        else joined.frameMs++;
        expect(() => compareReports([report, other])).toThrow(/recording 2.*uploadDelivery/);
      }
    }
  );

  it.each(['events', 'jobs'])('bounds opening work by the page sample before the %s snapshot', (mode) => {
    const report = opening(mode);
    const { sample } = report.profile;
    sample.atMs = sample.trace.jobs[0].queuedMs;
    expect(() => compareReports([opening(mode), report])).toThrow(/recording 2.*endedMs/);
    sample.atMs = 39.9;
    expect(() => compareReports([opening(mode), report])).toThrow(/recording 2.*frameMs/);
    sample.atMs = 49;
    sample.trace.endMs = sample.atMs - 0.001;
    expect(() => compareReports([opening(mode), report])).toThrow(/recording 2.*sample.trace.endMs/);
    sample.trace.endMs = 50.2;
    expect(compareReports([opening(mode), report]).pairs).toBe(1);
    const use = sample.trace.jobs[0].deliveries[0];
    Object.assign(use, { firstFrame: null, frameRevision: null, frameMs: null, staleMs: 49.1 });
    expect(() => compareReports([opening(mode), report])).toThrow(/recording 2.*staleMs/);
  });

  it.each(['events', 'jobs', 'off'])('checks independent opening probe times in %s', (mode) => {
    const report = opening(mode);
    report.profile.sample.atMs = 48.9;
    expect(() => compareReports([opening(mode), report])).toThrow(/recording 2.*atMs.*statusDetached/);
    report.profile.sample.atMs = 49;
    report.uploads.push({ atMs: 48.3, ms: 0.8, bytes: 4 });
    report.knownBytes = 8;
    expect(() => compareReports([opening(mode), report])).toThrow(/recording 2.*atMs.*uploads/);
    report.uploads.at(-1).ms = 0.7;
    report.textureWork.longTasks.push({ startTime: 2.5, duration: 51 });
    expect(() => compareReports([opening(mode), report])).toThrow(/recording 2.*atMs.*longTasks/);
    report.profile.sample.atMs = 54;
    expect(compareReports([opening(mode), report]).pairs).toBe(1);
  });

  it.each(['events', 'jobs', 'off'])('checks ordered status observations in %s', (mode) => {
    const report = opening(mode);
    for (const [statusAttached, statusDetached] of [
      [[], []],
      [[5], []],
      [[5, 30], [27]],
      [
        [5, 30],
        [27, 49],
      ],
      [
        [5, 5],
        [5, 5],
      ],
      [
        [5, 6],
        [27, 27],
      ],
    ]) {
      Object.assign(report.textureWork, { statusAttached, statusDetached });
      expect(compareReports([report, report]).pairs).toBe(1);
    }
    for (const [statusAttached, statusDetached] of [
      [[], [49]],
      [[5], [27, 49]],
      [
        [5, 30],
        [27, 28],
      ],
      [
        [10, 5],
        [27, 49],
      ],
      [
        [5, 6],
        [49, 27],
      ],
    ]) {
      Object.assign(report.textureWork, { statusAttached, statusDetached });
      expect(() => compareReports([opening(mode), report])).toThrow(/recording 2.*status/);
    }
    const long = opening(mode);
    long.profile.sample.atMs = 200;
    if (long.profile.sample.trace) long.profile.sample.trace.endMs = 200;
    long.textureWork.longTasks = [
      { startTime: 90, duration: 55 },
      { startTime: 4, duration: 58 },
    ];
    expect(() => compareReports([opening(mode), long])).toThrow(/recording 2.*longTasks/);
  });

  it.each(['events', 'jobs', 'off'])('requires a constructed worker for page activity in %s', (mode) => {
    const report = opening(mode);
    report.textureWork.workers = 3;
    expect(compareReports([report, report]).pairs).toBe(1);
    for (const workers of [undefined, -1, 0.5, 0]) {
      report.textureWork.workers = workers;
      expect(() => compareReports([opening(mode), report])).toThrow(/recording 2.*workers/);
    }
    const idle = opening(mode, true);
    expect(compareReports([idle, idle]).pairs).toBe(1);
    idle.textureWork.workers = 2;
    expect(compareReports([idle, idle]).pairs).toBe(1);
  });

  it.each(['events', 'jobs'])('checks workers per attempt even without a page probe in %s', (mode) => {
    for (const report of [opening(mode), edits(mode)]) {
      report.profile.sample.trace.jobs[0].attempts[0].workers = 0;
      expect(() => compareReports([report, report])).toThrow(/recording 1.*attempts\[0\].workers/);
    }
    const report = opening(mode);
    report.profile.sample.trace.jobs[0].attempts[0].workers = 2;
    expect(() => compareReports([report, report])).toThrow(/recording 1.*attempts\[0\].workers/);
    // With no pool policy the page probe alone bounds the number of workers.
    delete report.profile.sample.trace.policy;
    expect(() => compareReports([report, report])).toThrow(/recording 1.*textureWork.workers/);
    report.textureWork.workers = 2;
    expect(compareReports([report, report]).pairs).toBe(1);
  });

  it.each(['events', 'jobs'])('allows cancellation before a worker exists in %s', (mode) => {
    for (const sent of [false, true]) {
      const report = opening(mode, true);
      let now = 2;
      const recorder = new JobRecorder(() => 2, { timeOrigin: 500, now: () => now });
      const view = recorder.view();
      const job = view.create('noise-texture-2d', {});
      recorder.request(job, view.id, 2, now);
      job.record.queueDepth = 0;
      job.record.schedule = coldStart();
      job.start('worker', Number(sent));
      now = 10;
      if (sent) job.post();
      now = 12;
      job.finish('cancelled');
      now = 55;
      report.profile.sample.trace = recorder.snapshot(mode === 'events');
      report.textureWork.jobs[job.record.kind].sent = report.textureWork.workers = Number(sent);
      expect(compareReports([report, report]).pairs).toBe(1);
      if (sent) {
        report.textureWork.workers = 0;
        expect(() => compareReports([report, report])).toThrow(/recording 1.*workers/);
      }
    }
  });

  it.each(['events', 'jobs'])('binds successful worker replies to receipt order in %s', (mode) => {
    const report = opening(mode);
    const { trace } = report.profile.sample;
    const work = report.textureWork;
    const job = trace.jobs[0];
    const concurrent = concurrentJob(trace);
    // The second request completes first, without producing a visible texture.
    concurrent.endedMs = concurrent.attempts[0].endMs = 25;
    concurrent.attempts[0].residualMs--;
    Object.assign(concurrent.deliveries[0], {
      firstUploadMs: null,
      lastUploadMs: null,
      uploads: 0,
      uploadBytes: 0,
      uploadCpuMs: null,
      firstFrame: null,
      frameMs: null,
      frameRevision: null,
    });
    trace.summary = summarizeJobs(trace.jobs);
    work.workers = work.replies = 2;
    Object.assign(work.jobs[job.kind], { sent: 2, replies: 2 });
    work.replyTimes = [24.9, 25.1];
    expect(compareReports([report, report]).pairs).toBe(1);
    const bad = structuredClone(report);
    for (const times of [
      [10, 26],
      [20, 26],
      [24, 35],
      [25.1, 25.2],
      [25, 24.9],
      [24, 24.9],
    ]) {
      bad.textureWork.replyTimes = times;
      expect(() => compareReports([report, bad])).toThrow(/recording 2.*replyTimes/);
    }
    bad.textureWork.replyTimes = [25, 25];
    expect(compareReports([report, bad]).pairs).toBe(1);
  });

  it.each(['events', 'jobs'])('allows failed sends and a local retry without a page reply in %s', (mode) => {
    const report = opening(mode);
    const { trace } = report.profile.sample;
    const job = trace.jobs[0];
    const local = job.attempts[0];
    job.attempts.unshift({
      ...local,
      outcome: 'send-failed',
      postedMs: null,
      endMs: 14,
      executionStartMs: null,
      executionMs: null,
      residualMs: null,
      transferredOutputBytes: null,
      copiedOutputBytes: null,
    });
    Object.assign(local, {
      path: 'in-thread',
      workers: 0,
      startMs: 14,
      postedMs: null,
      startupMs: 2,
      executionMs: 10,
      residualMs: null,
      transferredOutputBytes: 0,
    });
    trace.summary = summarizeJobs(trace.jobs);
    report.textureWork.replies = 0;
    report.textureWork.replyTimes = [];
    report.textureWork.jobs[job.kind] = { ...probe, sendFailures: 1 };
    expect(compareReports([report, report]).pairs).toBe(1);
    report.textureWork.workers = 0;
    expect(() => compareReports([report, report])).toThrow(/recording 1.*textureWork.workers/);
    job.attempts[0].workers = 0;
    expect(() => compareReports([report, report])).toThrow(/recording 1.*attempts\[0\].workers/);
    job.attempts[0].outcome = 'start-failed';
    report.textureWork.jobs[job.kind].sendFailures = 0;
    expect(compareReports([report, report]).pairs).toBe(1);
    job.attempts[0].workers = 1;
    expect(() => compareReports([report, report])).toThrow(/recording 1.*attempts\[0\].workers/);
    delete trace.policy;
    expect(compareReports([report, report]).pairs).toBe(1);
  });

  it.each(['events', 'jobs'])('matches %s image submissions to distinct nested page calls', (mode) => {
    const report = opening(mode);
    const call = report.uploads[0];
    Object.assign(call, { atMs: 35.1, ms: 0.8, source: 'array' });
    report.uploads.unshift({ ...call, atMs: 33 });
    report.uploads.push({ ...call, atMs: 42 });
    report.knownBytes = 12;
    expect(compareReports([report, report]).pairs).toBe(1);
    const changed = structuredClone(report);
    for (const invalid of [{ atMs: 34.8 }, { ms: 1 }, { bytes: 3 }, { source: 'image' }]) {
      changed.uploads[1] = { ...call, ...invalid };
      changed.knownBytes = 8 + changed.uploads[1].bytes;
      expect(() => compareReports([report, changed])).toThrow(/recording 2.*uploads/);
    }
    const { trace } = report.profile.sample;
    const row = trace.jobs[0];
    Object.assign(call, { atMs: 35, ms: 0 });
    Object.assign(row.deliveries[0], { lastUploadMs: 35, uploadCpuMs: 0 });
    if (trace.uploads) trace.uploads[0].cpuMs = 0;
    row.deliveries.push({ ...row.deliveries[0], index: 1, view: row.deliveries[0].view + 1 });
    if (trace.uploads) trace.uploads.push({ ...trace.uploads[0], delivery: 1, view: row.deliveries[1].view });
    trace.summary = summarizeJobs(trace.jobs);
    expect(() => compareReports([report, report])).toThrow(/recording 1.*uploads/);
    report.uploads.splice(2, 0, { ...call });
    report.knownBytes += 4;
    expect(compareReports([report, report]).pairs).toBe(1);
  });

  it.each(['events', 'jobs'])('checks the ends of a multi-call %s upload, even with equal clocks', (mode) => {
    const report = opening(mode);
    report.profile.sample = sample(mode, false, true);
    report.uploads.push({ atMs: 50, ms: 1, bytes: 4 }, { atMs: 52, ms: 0, bytes: 4 });
    report.knownBytes = 12;
    expect(compareReports([report, report]).pairs).toBe(1);
    const bad = structuredClone(report);
    bad.uploads[0].atMs -= 0.3;
    expect(() => compareReports([report, bad])).toThrow(/recording 2.*uploads/);
    bad.uploads[0].atMs = 35.3;
    expect(() => compareReports([report, bad])).toThrow(/recording 2.*uploads/);
    bad.uploads[0].atMs = 35;
    bad.uploads[1].ms += 0.3;
    expect(() => compareReports([report, bad])).toThrow(/recording 2.*uploads/);
  });

  it.each(['web', 'vscode'])('requires a single %s submission to fill its measured span', (host) => {
    const report = host === 'web' ? sameFrame('jobs') : desktop(sameFrame('jobs'));
    const changed = structuredClone(report);
    const { sample, samples } = changed.profile;
    sample.trace.jobs[0].deliveries[0].uploadCpuMs = samples[1].submissions[0].uploadCpuMs = 0;
    expect(() => compareReports([report, changed])).toThrow(/recording 2.*uploadCpuMs/);
    sample.trace.jobs[0].deliveries[0].lastUploadMs = samples[1].submissions[0].lastUploadMs = 35;
    expect(compareReports([report, changed]).pairs).toBe(1);
  });

  describe.each(['web', 'vscode'])('compact %s uploads either side of a draw', (host) => {
    function compareTotal(uploadCpuMs, frameMs = 40) {
      const report = edits('jobs');
      if (host === 'vscode') desktop(report);
      report.profile.sample = sample('jobs', false, true);
      const { trace } = report.profile.sample;
      const [opening, save] = report.profile.samples;
      const [job] = trace.jobs;
      const [use] = job.deliveries;
      const { uploads, uploadBytes, lastUploadMs } = use;
      Object.assign(use, { frameMs, uploadCpuMs });
      trace.summary = summarizeJobs(trace.jobs);
      opening.submissions = [];
      save.jobIds = [job.id];
      save.submissions = [{ job: job.id, delivery: 0, uploads, uploadBytes, lastUploadMs, uploadCpuMs }];
      return compareReports([report, report]);
    }

    function compareSave(frameMs) {
      const report = refilter('jobs', false);
      if (host === 'vscode') desktop(report);
      // The previous sample ended uploads at 36.125. This save needs 1.125 ms before 66.125.
      Object.assign(report.profile.sample.trace.jobs[0].deliveries[0], { frameMs, frameRevision: 3 });
      return compareReports([report, report]);
    }

    it('allows the full span when the draw immediately follows the first upload', () => {
      expect(compareTotal(16, 36).pairs).toBe(1);
    });

    it('allows two calls occupying exactly 35–36 and 40–51', () => {
      expect(compareTotal(12).pairs).toBe(1);
    });

    it.each([12.001, 16])('rejects %f ms that includes time waiting for the draw', (cpu) => {
      expect(() => compareTotal(cpu)).toThrow(/deliveries\[0\].uploadCpuMs/);
    });

    it.each([65, 65 + 5e-7])('allows a later save at its rounded limit with a draw at %f', (frame) => {
      expect(compareSave(frame).pairs).toBe(1);
    });

    it.each([65.0001, 66])('rejects a later save with too little time after a draw at %f', (frame) => {
      expect(() => compareSave(frame)).toThrow(/samples\[1\].submissions\[0\].uploadCpuMs/);
    });
  });

  it.each(['web', 'vscode'])('checks single calls across compact %s submissions in any order', (host) => {
    const report = host === 'web' ? sameFrame('jobs') : desktop(sameFrame('jobs'));
    const changed = structuredClone(report);
    const { sample, samples } = changed.profile;
    const [second] = samples[1].submissions.reverse();
    const use = sample.trace.jobs[1].deliveries[0];
    expect(compareReports([report, changed]).pairs).toBe(1);
    use.firstUploadMs = 35.25;
    use.uploadCpuMs = second.uploadCpuMs = 1.75;
    expect(() => compareReports([report, changed])).toThrow(/recording 2.*submissions/);
    use.firstUploadMs = use.lastUploadMs = second.lastUploadMs = 36;
    use.uploadCpuMs = second.uploadCpuMs = 0;
    expect(compareReports([report, changed]).pairs).toBe(1);
  });

  it.each(['web', 'vscode'])('allows interleaved compact %s calls only within the available time', (host) => {
    const report = host === 'web' ? sameFrame('jobs') : desktop(sameFrame('jobs'));
    const { sample, samples } = report.profile;
    const calls = { uploads: 2, uploadBytes: 8, uploadCpuMs: 2, lastUploadMs: 38 };
    Object.assign(sample.trace.jobs[0].deliveries[0], calls);
    Object.assign(samples[1].submissions[0], calls);
    sample.trace.summary = summarizeJobs(sample.trace.jobs);
    expect(compareReports([report, report]).pairs).toBe(1);
    const changed = structuredClone(report);
    const { sample: after, samples: rows } = changed.profile;
    after.trace.jobs[0].deliveries[0].uploadCpuMs = rows[1].submissions[0].uploadCpuMs = 3;
    after.trace.summary = summarizeJobs(after.trace.jobs);
    expect(() => compareReports([report, changed])).toThrow(/recording 2.*submissions overlap/);
    rows.forEach((row) => delete row.submissions);
    expect(() => compareReports([report, changed])).toThrow(/recording 2.*submissions overlap/);
  });

  describe.each([
    ['web', 'compact'],
    ['vscode', 'compact'],
    ['web', 'legacy'],
    ['vscode', 'legacy'],
  ])('%s %s interleaved uploads', (host, format) => {
    function batches(first, second, reverse) {
      const report = sameFrame('jobs');
      if (host === 'vscode') desktop(report);
      const { sample, samples } = report.profile;
      const { jobs } = sample.trace;
      for (const [index, [start, before, frame, end, cpu]] of [first, second].entries()) {
        const calls = { uploads: 4, uploadBytes: 16, lastUploadMs: end, uploadCpuMs: cpu };
        Object.assign(jobs[index].deliveries[0], calls, {
          firstUploadMs: start,
          lastUploadAtFrameMs: before,
          frameMs: frame,
          view: first[2] === second[2] ? 1 : index + 1,
        });
        Object.assign(samples[1].submissions[index], calls);
      }
      if (reverse) {
        samples[1].submissions.reverse();
        samples[1].jobIds.reverse();
        jobs.reverse();
      }
      sample.trace.summary = summarizeJobs(jobs);
      if (format === 'legacy') samples.forEach((row) => delete row.submissions);
      return report;
    }

    function addBatch(report, job, [start, before, frame, end, cpu]) {
      const { sample, samples } = report.profile;
      const delivery = job.deliveries.length;
      const calls = { uploads: 4, uploadBytes: 16, lastUploadMs: end, uploadCpuMs: cpu };
      job.deliveries.push({
        ...job.deliveries[0],
        ...calls,
        index: delivery,
        view: 2 + delivery,
        firstUploadMs: start,
        lastUploadAtFrameMs: before,
        frameMs: frame,
      });
      samples[1].submissions?.push({ ...calls, job: job.id, delivery });
      sample.trace.summary = summarizeJobs(sample.trace.jobs);
    }

    it.each([false, true])(
      'counts only the shared upload time outside both waits, reversed %s',
      (reverse) => {
        const atLimit = [35, 37, 40, 42, 2];
        const overLimit = [35, 37, 40, 42, 3];
        const valid = batches(atLimit, atLimit, reverse);
        const invalid = batches(overLimit, overLimit, reverse);
        expect(compareReports([valid, valid]).pairs).toBe(1);
        expect(() => compareReports([valid, invalid])).toThrow(/recording 2.*submissions overlap/);
      }
    );

    describe.each([false, true])('staggered uploads, reversed %s', (reverse) => {
      function staggered(cpu, extra) {
        const report = batches([35, 37, 40, 42, 3.5], [36, 38, 43, 44, cpu], reverse);
        const { jobs } = report.profile.sample.trace;
        const second = jobs[reverse ? 0 : 1].deliveries[0];
        Object.assign(second, { view: 1, firstFrame: 8 });
        if (extra) addBatch(report, jobs[reverse ? 1 : 0], extra);
        return report;
      }
      // The two jobs can share only 35–38, 40–42 and 43–44.
      it.each([
        ['no other batch', 2.5, undefined],
        ['a third batch inside the shared wait', 2.5, [38.125, 39, 39.5, 39.875, 0.125]],
        ['a third batch touching the second', 2.375, [37.75, 39, 39.5, 39.875, 0.125]],
      ])('limits the two batches to their own intervals with %s', (_label, limit, extra) => {
        const valid = staggered(limit, extra);
        expect(compareReports([valid, valid]).pairs).toBe(1);
        expect(() => compareReports([valid, staggered(3, extra)])).toThrow(
          /recording 2.*submissions overlap/
        );
      });
    });

    it.each([false, true])(
      'can split the shared millisecond and reassign spare upload time, reversed %s',
      (reverse) => {
        // The jobs split 35.5–36.5 equally and each needs its entire millisecond after its draw.
        const report = batches([35, 37, 40, 41, 2.5], [35.5, 36.5, 43, 44, 1.5], reverse);
        expect(compareReports([report, report]).pairs).toBe(1);
      }
    );

    it('allows rounding once across the contending batches', () => {
      const first = [35, 37, 40, 41, 2.5];
      const rounded = batches(first, [35.5, 36.5, 43, 44, 1.5 + 5e-7], false);
      const invalid = batches(first, [35.5, 36.5, 43, 44, 1.5 + 2e-6], false);
      expect(compareReports([rounded, rounded]).pairs).toBe(1);
      expect(() => compareReports([rounded, invalid])).toThrow(/recording 2.*submissions overlap/);
    });

    it('counts three overlapping batches without borrowing from idle or disjoint deliveries', () => {
      function overlap(cpu) {
        const report = batches([35, 37, 40, 42, 2.5], [36, 38, 43, 44, 2], false);
        const job = report.profile.sample.trace.jobs[0];
        for (const batch of [
          [37, 38, 41, 42, cpu],
          [38, 39, 40, 41, 0],
          [45, 46, 48, 49, 0.25],
        ]) {
          addBatch(report, job, batch);
        }
        return report;
      }
      const valid = overlap(1.5);
      expect(compareReports([valid, valid]).pairs).toBe(1);
      expect(() => compareReports([valid, overlap(1.75)])).toThrow(/recording 2.*submissions overlap/);
    });

    it.each([false, true])('allows distinct waits and rounded zeroes, reversed %s', (reverse) => {
      const full = [35, 37, 40, 42, 4];
      for (const other of [
        [35, 35, 37, 40, 3],
        [37, 38, 39, 40, 2],
        [35, 37, 40, 42, 0],
        [36, 38, 40, 43, 2],
      ]) {
        const report = batches(full, other, reverse);
        expect(compareReports([report, report]).pairs).toBe(1);
      }
      const invalid = batches(full, [36, 38, 40, 43, 2.01], reverse);
      expect(() => compareReports([invalid, invalid])).toThrow(/submissions overlap/);
    });

    // The batch has 35–37 and 40–42. The other delivery makes a single 1 ms call.
    function compare(start, uploadCpuMs) {
      const report = sameFrame('jobs');
      if (host === 'vscode') desktop(report);
      const { sample, samples } = report.profile;
      const [multi, single] = sample.trace.jobs.map((job) => job.deliveries[0]);
      const [batch, call] = samples[1].submissions;
      const calls = { uploads: 3, uploadBytes: 12, lastUploadMs: 42, uploadCpuMs };
      Object.assign(multi, calls, { lastUploadAtFrameMs: 37 });
      Object.assign(batch, calls);
      single.firstUploadMs = start;
      single.lastUploadMs = call.lastUploadMs = start + 1;
      sample.trace.summary = summarizeJobs(sample.trace.jobs);
      if (format === 'legacy') samples.forEach((row) => delete row.submissions);
      return compareReports([report, report]);
    }

    it('allows a single call during the wait for the draw', () => {
      expect(compare(38, 4).pairs).toBe(1);
    });

    it('allows the full remaining time around a single call', () => {
      expect(compare(35.5, 3).pairs).toBe(1);
    });

    it('rejects charging the batch for time occupied by the single call', () => {
      expect(() => compare(35.5, 4)).toThrow(/submissions overlap/);
    });
  });

  it.each(['web', 'vscode'])('bounds two compact %s multi-call ranges even in reverse order', (host) => {
    const report = host === 'web' ? sameFrame('jobs') : desktop(sameFrame('jobs'));
    const { sample, samples } = report.profile;
    for (const [i, cpu] of [1, 2].entries()) {
      const calls = { uploads: 2, uploadBytes: 8, uploadCpuMs: cpu, lastUploadMs: 38 };
      Object.assign(sample.trace.jobs[i].deliveries[0], calls);
      Object.assign(samples[1].submissions[i], calls);
    }
    samples[1].submissions.reverse();
    sample.trace.summary = summarizeJobs(sample.trace.jobs);
    expect(compareReports([report, report]).pairs).toBe(1);
    sample.trace.jobs[0].deliveries[0].uploadCpuMs = samples[1].submissions[1].uploadCpuMs = 1.25;
    sample.trace.summary = summarizeJobs(sample.trace.jobs);
    expect(() => compareReports([report, report])).toThrow(/recording 1.*submissions overlap/);
    sample.trace.jobs[1].deliveries[0].uploadCpuMs = samples[1].submissions[0].uploadCpuMs = 0;
    sample.trace.summary = summarizeJobs(sample.trace.jobs);
    expect(compareReports([report, report]).pairs).toBe(1);
  });

  it('checks compact upload capacity across views on opening', () => {
    const report = opening('jobs');
    report.uploads = [35, 36, 37].map((atMs) => ({ atMs, ms: 1, bytes: 4 }));
    report.knownBytes = 12;
    const { trace } = report.profile.sample;
    const uses = trace.jobs[0].deliveries;
    uses.push({ ...uses[0], view: uses[0].view + 1, index: 1, firstUploadMs: 36, lastUploadMs: 37 });
    Object.assign(uses[0], { uploads: 2, uploadBytes: 8, uploadCpuMs: 2, lastUploadMs: 38 });
    trace.summary = summarizeJobs(trace.jobs);
    expect(compareReports([report, report]).pairs).toBe(1);
    uses[0].uploadCpuMs = 3;
    expect(() => compareReports([report, report])).toThrow(/recording 1.*submissions overlap/);
  });

  it('checks the first single-call window even when a later save uploads again', () => {
    const report = refilter('jobs');
    const { samples, sample } = report.profile;
    const { trace } = sample;
    samples[1].submissions[0].uploads = 1;
    trace.jobs[0].deliveries[0].uploads -= 8;
    trace.summary = summarizeJobs(trace.jobs);
    expect(compareReports([report, report]).pairs).toBe(1);
    samples[1].submissions[0].uploadCpuMs--;
    samples[2].submissions[0].uploadCpuMs++;
    expect(() => compareReports([report, report])).toThrow(/submissions\[0\].uploadCpuMs/);
  });

  it.each(['web', 'vscode'])('clips a shared wait to each compact %s sample', (host) => {
    const report = refilter('jobs', false);
    if (host === 'vscode') desktop(report);
    const { sample, samples } = report.profile;
    const { trace } = sample;
    const second = concurrentJob(trace);
    samples[0].jobIds.push(second.id);
    for (const row of samples) row.submissions.push({ ...row.submissions[0], job: second.id });
    // The middle sample starts at 50 on web, 53 on desktop. It has no uploads from 66.125 to 70.
    const half = (66.125 - (host === 'web' ? 50 : 53) + 2) / 2;
    for (const [i, job] of trace.jobs.entries()) {
      samples[0].submissions[i].uploadCpuMs = 0.5;
      Object.assign(samples[1].submissions[i], { lastUploadMs: 72, uploadCpuMs: half });
      Object.assign(job.deliveries[0], {
        frameMs: 70,
        frameRevision: 3,
        lastUploadAtFrameMs: 66.125,
        uploadCpuMs: 0.5 + half + 1.125,
      });
    }
    trace.summary = summarizeJobs(trace.jobs);
    expect(compareReports([report, report]).pairs).toBe(1);
    samples[1].submissions[1].uploadCpuMs += 0.25;
    second.deliveries[0].uploadCpuMs += 0.25;
    trace.summary = summarizeJobs(trace.jobs);
    expect(() => compareReports([report, report])).toThrow(/samples\[1\].submissions overlap/);
  });

  it.each(['web', 'vscode'])('allows interleaved %s jobs only with serial upload events', (host) => {
    const report = host === 'web' ? sameFrame('events') : desktop(sameFrame('events'));
    const { trace } = report.profile.sample;
    Object.assign(trace.jobs[0].deliveries[0], {
      uploads: 2,
      uploadBytes: 8,
      uploadCpuMs: 2,
      lastUploadMs: 38,
    });
    trace.uploads.push({ ...trace.uploads[0], atMs: 37 });
    trace.summary = summarizeJobs(trace.jobs);
    expect(compareReports([report, report]).pairs).toBe(1);
    const changed = structuredClone(report);
    const bad = changed.profile.sample.trace;
    bad.uploads[1].atMs = 35.25;
    Object.assign(bad.jobs[1].deliveries[0], { firstUploadMs: 35.25, lastUploadMs: 36.25 });
    expect(() => compareReports([report, changed])).toThrow(/recording 2.*uploads\[1\].atMs/);
  });

  it.each(['events', 'jobs', 'off'])('requires sequential page calls on a single clock in %s', (mode) => {
    const report = opening(mode);
    report.uploads.push({ atMs: 36, ms: 0.1, bytes: 4 });
    report.knownBytes = 8;
    expect(compareReports([report, report]).pairs).toBe(1);
    report.uploads[0].atMs += 0.3;
    expect(() => compareReports([report, report])).toThrow(/recording 1.*uploads order/);
  });

  it('allows calls of the page and of a render worker at the same time', () => {
    const report = opening('off');
    report.uploads = [
      { thread: 'page', atMs: 35, ms: 2, bytes: 4 },
      { thread: 'worker 1', atMs: 36, ms: 2, bytes: 4 },
    ];
    report.knownBytes = 8;
    expect(compareReports([report, report]).pairs).toBe(1);
    report.uploads[1].thread = 'page';
    expect(() => compareReports([report, report])).toThrow(/uploads order/);
  });

  it('refuses a job trace on the clock of a render worker, which no page time compares with', () => {
    const report = opening();
    report.profile.sample.timeOrigin = 500;
    expect(compareReports([report, report]).pairs).toBe(1);
    report.profile.sample.timeOrigin = 460;
    expect(() => compareReports([report, report])).toThrow(/a render worker recorded.*--render-thread page/);
  });

  it('refuses edits drawn on the page thread beside edits a render worker drew', () => {
    const onPage = { ...edits(), renderThread: 'page' };
    expect(compareReports([onPage, onPage]).setup.renderThread).toBe('page');
    expect(() => compareReports([edits(), onPage])).toThrow(/different environment.*renderThread/);
  });

  it.each(['events', 'jobs'])('rejects a draw after its opening or final edit sample in %s', (mode) => {
    const report = refilter(mode, false);
    report.profile.samples[0].atMs = 39.9;
    expect(() => compareReports([refilter(mode, false), report])).toThrow(/recording 2.*frameMs window/);
    const edited = edits(mode);
    edited.profile.sample.atMs = edited.profile.samples[1].atMs = 39.9;
    expect(() => compareReports([edits(mode), edited])).toThrow(/recording 2.*frameMs/);
  });

  it('retains timing and byte measurements for different widths of the same workload', () => {
    const a = opening(),
      b = opening();
    a.profile.sample.trace.policy = jobPolicy(1, 8);
    b.profile.sample.trace.policy = jobPolicy(4, 8);
    a.profile.sample.memory = { rendererCount: 1, peakRendererRssBytes: 8192 };
    b.profile.sample.memory = { rendererCount: 2, peakRendererRssBytes: 12288 };
    const result = compareReports([a, b]);
    expect(result.coverage.map((row) => row.policy.width)).toEqual([1, 4]);
    expect(Object.fromEntries(result.results.map((row) => [row.metric, row.before]))).toMatchObject({
      jobPeakActive: 1,
      jobPeakLiveWorkers: 1,
      jobScheduledBytes: 11,
      jobPeakReservedBytes: 11,
      jobColdStarts: 1,
      jobColdStartToExecutionMs: 3,
      jobElapsedMs: 16,
      jobThroughApplyMs: 22,
      jobOverlapMs: 0,
      rendererCount: 1,
      peakRendererRssBytes: 8192,
    });
    expect(result.results.find((row) => row.metric === 'peakRendererRssBytes')).toMatchObject({
      beforeP90: 8192,
      afterP90: 12288,
      series: [8192, 12288],
    });
    b.profile.sample.trace.policy = jobPolicy(4, 6);
    expect(() => compareReports([a, b])).toThrow(/hardwareConcurrency/);
    b.profile.sample.trace.policy = jobPolicy(4, 8);
    expect(() => compareReports([a, b, b, b])).toThrow(/same side.*policy/);
  });

  it.each([14, 15])('checks worker counts with an overlapping post at %i ms', (post) => {
    const report = sameFrame('events');
    const trace = report.profile.sample.trace;
    const second = trace.jobs[1];
    Object.assign(second.attempts[0], {
      postedMs: post,
      startupMs: post - 13,
      residualMs: 26 - post - 8,
    });
    expect(
      compareReports([report, report]).results.find((r) => r.metric === 'jobOverlapMs' && r.label === 'burst')
        .before
    ).toBe(8);
    const first = trace.jobs[0].attempts[0];
    first.workers = 2;
    expect(() => compareReports([report, report])).toThrow(/workers/);
    second.attempts[0].workers = 1;
    if (post === 14) expect(compareReports([report, report]).pairs).toBe(1);
    else expect(() => compareReports([report, report])).toThrow(/workers/);
    first.workers = 1;
    expect(() => compareReports([report, report])).toThrow(/workers/);
    trace.policy = jobPolicy(1, 8);
    Object.assign(second.schedule, { active: 1, inFlightBytes: 11 });
    expect(() => compareReports([report, report])).toThrow(/policy.width/);
  });

  it('requires a completed cold acquisition before warm reuse, even with failed starts', () => {
    const report = cancelledJobs([
      { start: 10, retry: 11, end: 12 },
      { start: 13, end: 14 },
      { start: 15, posted: 16, end: 19, workers: 1 },
    ]);
    expect(compareReports([report, report]).pairs).toBe(1);
    const last = report.profile.sample.trace.jobs.at(-1);
    last.schedule.cold = false;
    expect(() => compareReports([report, report])).toThrow(/cold/);
    last.schedule.cold = true;
    last.attempts[0].workers = 2;
    expect(() => compareReports([report, report])).toThrow(/workers/);
  });

  it('checks live workers through a lost worker retry and a tied replacement', () => {
    const report = cancelledJobs([
      { start: 11, posted: 12, end: 24, workers: 1 },
      {
        start: 13,
        posted: 14,
        retry: 16,
        reason: 'worker-error',
        end: 18,
        active: 2,
        inFlightBytes: 22,
        workers: 2,
      },
      { start: 18, retry: 19, end: 20, active: 2, inFlightBytes: 22, workers: 1 },
      { start: 20, end: 21, active: 2, inFlightBytes: 22, workers: 1 },
      { start: 24, posted: 24, end: 26, workers: 1 },
    ]);
    expect(compareReports([report, report]).pairs).toBe(1);
    const failed = report.profile.sample.trace.jobs[2].attempts[0];
    failed.workers = 0;
    expect(() => compareReports([report, report])).toThrow(/workers/);
    failed.workers = 2;
    expect(() => compareReports([report, report])).toThrow(/workers/);
  });

  it('allows idle worker loss after failed sends and reuse on the same clock tick', () => {
    const report = cancelledJobs([
      { start: 11, posted: 12, retry: 12, reason: 'send-failed', end: 15, workers: 1 },
      {
        start: 13,
        posted: 14,
        retry: 14,
        reason: 'send-failed',
        end: 15,
        active: 2,
        inFlightBytes: 22,
        workers: 2,
      },
      { start: 15, posted: 15, end: 15, workers: 1, cold: false },
      { start: 16, posted: 17, end: 18, workers: 1 },
    ]);
    expect(compareReports([report, report]).pairs).toBe(1);
  });

  it.each([13, 16])('checks whole-pool occupancy and bytes with a second dispatch at %i ms', (start) => {
    const report = cancelledJobs([
      { start: 13, end: 26 },
      { start, end: 24, active: 2, bytes: 7, inFlightBytes: 18 },
    ]);
    expect(compareReports([report, report]).pairs).toBe(1);
    const second = report.profile.sample.trace.jobs[1].schedule;
    second.inFlightBytes = second.bytes;
    expect(() => compareReports([report, report])).toThrow(/schedule.*inFlightBytes/);
    second.active = 1;
    expect(() => compareReports([report, report])).toThrow(/schedule.active/);
  });

  it('rejects concurrent reservations over the cap even if both claim to run alone', () => {
    const bytes = 100 * 1024 * 1024;
    const report = cancelledJobs([
      { start: 13, end: 26, bytes },
      { start: 14, end: 24, bytes },
    ]);
    expect(() => compareReports([report, report])).toThrow(/policy.byteLimit/);
  });

  it('checks occupancy through the end of a local retry', () => {
    const report = cancelledJobs([
      { start: 13, retry: 14, end: 26 },
      { start: 16, end: 24, active: 2, inFlightBytes: 22 },
    ]);
    expect(compareReports([report, report]).pairs).toBe(1);
    const trace = report.profile.sample.trace;
    Object.assign(trace.jobs[1].schedule, { active: 1, inFlightBytes: 11 });
    expect(() => compareReports([report, report])).toThrow(/schedule.active/);
    trace.policy = jobPolicy('auto', 2);
    expect(() => compareReports([report, report])).toThrow(/policy.width/);
  });

  it('allows either dispatch order across a tied release and a zero-duration cancellation', () => {
    const report = cancelledJobs([
      { start: 11, end: 20, bytes: 9 },
      { start: 20, end: 25, bytes: 30, active: 2, inFlightBytes: 38 },
      { start: 20, end: 24, bytes: 8, active: 2, inFlightBytes: 17 },
      { start: 20, end: 20, bytes: 10, active: 2, inFlightBytes: 19 },
    ]);
    expect(compareReports([report, report]).pairs).toBe(1);
    report.profile.sample.trace.jobs.at(-1).schedule.inFlightBytes = 21;
    expect(() => compareReports([report, report])).toThrow(/jobs\[3\].schedule/);
  });

  it.each([20, 25])('checks distinct tied peers for a dispatch ending at %i ms', (end) => {
    const report = cancelledJobs(
      [
        { start: 20, end: 20, bytes: 7 },
        { start: 20, end: 20, bytes: 7, active: 2, inFlightBytes: 14 },
        { start: 20, end: 20, bytes: 13, active: 3, inFlightBytes: 27 },
        { start: 20, end: 20, bytes: 31 },
        { start: 20, end, bytes: 10, active: 4, inFlightBytes: 37 },
      ],
      jobPolicy(4, 8)
    );
    const last = report.profile.sample.trace.jobs.at(-1).schedule;
    expect(compareReports([report, report]).pairs).toBe(1);
    last.inFlightBytes = 43;
    expect(() => compareReports([report, report])).toThrow(/schedule/);
    Object.assign(last, { active: 3, inFlightBytes: 24 });
    expect(compareReports([report, report]).pairs).toBe(1);
    last.inFlightBytes = 36;
    expect(() => compareReports([report, report])).toThrow(/schedule/);
    last.inFlightBytes = 27;
    expect(() => compareReports([report, report])).toThrow(/schedule/);
  });

  it('checks a full recording of cancellations on one clock tick', () => {
    const report = cancelledJobs(
      [
        { start: 20, end: 20, bytes: 1000 },
        { start: 20, end: 20, bytes: 1000, active: 2, inFlightBytes: 2000 },
        { start: 20, end: 20, bytes: 1000, active: 3, inFlightBytes: 3000 },
        ...Array.from({ length: 509 }, (_, i) => ({
          start: 20,
          end: 20,
          bytes: i + 1,
          active: 4,
          inFlightBytes: 3000 + i + 1,
        })),
      ],
      jobPolicy(4, 8)
    );
    expect(compareReports([report, report]).pairs).toBe(1);
  });

  it('accepts an oversized exclusive job followed by an immediate cancellation on a two-core host', () => {
    const report = cancelledJobs(
      [
        { start: 13, end: 26, bytes: 160 * 1024 * 1024 },
        { end: 17 },
        { start: 26, end: 26 },
        { start: 26, end: 27 },
      ],
      jobPolicy(4, 2)
    );
    expect(compareReports([report, report]).pairs).toBe(1);
  });

  it('rejects an extra slot with no other scheduled job', () => {
    const report = cancelledJobs([{ start: 10, end: 14, active: 2, inFlightBytes: 22 }]);
    expect(() => compareReports([report, report])).toThrow(/schedule.active/);
  });

  it('reserves both atlas backing stores and the output', () => {
    const report = edits();
    const trace = report.profile.sample.trace;
    const job = trace.jobs[0];
    job.kind = 'padded-atlas';
    job.inputBytes = job.attempts[0].copiedInputBytes = 36864;
    job.outputBytes = job.attempts[0].transferredOutputBytes = 46656;
    trace.uploads[0].bytes = job.deliveries[0].uploadBytes = job.outputBytes;
    trace.summary = summarizeJobs(trace.jobs);
    const reserve = (bytes) => Object.assign(job.schedule, { bytes, inFlightBytes: bytes });
    reserve(120384);
    expect(compareReports([report, report]).pairs).toBe(1);
    for (const bytes of [120383, 83520, 46656]) {
      reserve(bytes);
      expect(() => compareReports([report, report])).toThrow(/schedule/);
    }
  });

  it.each([undefined, 14])('reserves the atlas and its clone before output with retry at %s', (retry) => {
    const report = cancelledJobs([{ start: 13, retry, end: 26, bytes: 73728 }]);
    const job = report.profile.sample.trace.jobs[0];
    job.kind = 'padded-atlas';
    job.inputBytes = 36864;
    expect(compareReports([report, report]).pairs).toBe(1);
    Object.assign(job.schedule, { bytes: 73727, inFlightBytes: 73727 });
    expect(() => compareReports([report, report])).toThrow(/schedule/);
  });

  it.each([
    ['policy', (s) => (s.trace.policy.width = 99)],
    ['schedule', (s) => delete s.trace.jobs[0].schedule],
    ['schedule', (s) => (s.trace.jobs[0].schedule.active = 0)],
    ['schedule', (s) => (s.trace.jobs[0].schedule.inFlightBytes = 0)],
    ['schedule', (s) => Object.assign(s.trace.jobs[0].schedule, { bytes: 0, inFlightBytes: 0 })],
    ['queueDepth', (s) => (s.trace.jobs[0].queueDepth = null)],
    ['queueDepth', (s) => (s.trace.jobs[0].queueDepth = -1)],
    ['workers', (s) => (s.trace.jobs[0].attempts[0].workers = 0)],
    ['cold', (s) => (s.trace.jobs[0].schedule.cold = false)],
    ['memory', (s) => (s.memory = { rendererCount: 2, peakRendererRssBytes: 0 })],
  ])('rejects corrupted scheduler data in %s', (reason, change) => {
    const bad = opening();
    change(bad.profile.sample);
    expect(() => compareReports([opening(), bad])).toThrow(new RegExp('recording 2.*' + reason));
  });

  it('distinguishes unknown pool depth from a missing field and accepts legacy zeroes', () => {
    const fallback = localAttempt('in-thread', 'success');
    fallback.profile.sample.trace.jobs[0].queueDepth = null;
    expect(() => compareReports([fallback, fallback])).toThrow(/recording 1.*queueDepth/);
    delete fallback.profile.sample.trace.jobs[0].schedule;
    for (const report of [fallback, localAttempt('sync', 'success'), cancelledJobs([{ end: 14 }])]) {
      const job = report.profile.sample.trace.jobs[0];
      expect(job.queueDepth).toBeNull();
      expect(compareReports([report, report]).pairs).toBe(1);
      job.queueDepth = 0;
      expect(compareReports([report, report]).pairs).toBe(1);
      delete job.queueDepth;
      expect(() => compareReports([report, report])).toThrow(/recording 1.*queueDepth/);
    }
  });

  it('rejects a compact draw with another window of uploads before the claimed frame', () => {
    const bad = refilter('jobs', false);
    const use = bad.profile.sample.trace.jobs[0].deliveries[0];
    use.frameMs = 105;
    use.frameRevision = 4;
    expect(() => compareReports([refilter('jobs', false), bad])).toThrow(/recording 2.*lastUploadAtFrameMs/);
  });

  it.each(['events', 'jobs'])('attributes a later reveal and resubmissions by save in %s', (mode) => {
    for (const hidden of [false, true]) {
      const report = refilter(mode, hidden);
      const { results } = compareReports([report, structuredClone(report)]);
      const metrics = (name) =>
        Object.fromEntries(
          results.filter((row) => row.label === name).map((row) => [row.metric, row.before])
        );
      expect(metrics('Opening')).toMatchObject({
        jobCount: 1,
        jobAttempts: 1,
        jobExecutionMs: 8,
        jobUploads: hidden ? 0 : 9,
      });
      for (const label of ['show', 'sampler']) {
        expect(metrics(label)).toMatchObject({
          jobCount: 0,
          jobAttempts: 0,
          jobUploads: 9,
          jobUploadBytes: 36,
          jobUploadCpuMs: 1.125,
        });
        expect(metrics(label).jobExecutionMs).toBeUndefined();
      }
      expect(metrics('Opening').openingFirstJobFrameMs).toBe(hidden ? undefined : 40);
      expect(metrics('show').writeToFirstJobFrameMs).toBe(hidden ? 20 : undefined);
      expect(metrics('sampler').writeToFirstJobFrameMs).toBeUndefined();
      const control = compareReports([refilter('off', hidden), report]);
      expect(control.results.some((row) => row.metric === 'jobUploads')).toBe(false);
    }
  });

  it.each(['events', 'jobs'])('checks each capture against later draws and submissions in %s', (mode) => {
    const early = refilter(mode);
    early.edits[0].timing.screenshotMs = 19.9;
    expect(() => compareReports([refilter(mode), early])).toThrow(/recording 2.*edits\[0\].*screenshotMs/);
    early.edits[0].timing.screenshotMs = 20;
    early.edits[1].timing.screenshotMs = 16.1;
    expect(() => compareReports([refilter(mode), early])).toThrow(/recording 2.*edits\[1\].*screenshotMs/);
    early.edits[1].timing.screenshotMs = 16.125;
    expect(compareReports([refilter(mode), early]).pairs).toBe(1);
  });

  it.each([5.3, 24.9, 26.9, 28.9, 32.9])('rejects screenshotMs %f before the job finishes', (ms) => {
    const early = edits();
    early.edits[0].timing.screenshotMs = ms;
    expect(() => compareReports([edits(), early])).toThrow(/recording 2.*edits\[0\].*screenshotMs/);
  });

  it('keeps unambiguous older reports and rejects missing or inconsistent compact windows', () => {
    const simple = edits('jobs');
    delete simple.profile.sample.trace.jobs[0].deliveries[0].index;
    expect(compareReports([simple, simple]).pairs).toBe(1);
    const changed = refilter('jobs');
    const { samples } = changed.profile;
    const delta = samples[1].submissions[0];
    delta.uploadBytes++;
    expect(() => compareReports([refilter('jobs'), changed])).toThrow(/recording 2.*submissions totals/);
    delta.uploadBytes--;
    delta.delivery++;
    expect(() => compareReports([refilter('jobs'), changed])).toThrow(/recording 2.*job\/delivery/);
    delta.delivery--;
    samples[0].submissions.push(samples[1].submissions.pop());
    expect(() => compareReports([refilter('jobs'), changed])).toThrow(/recording 2.*samples\[0\] window/);
    for (const s of samples) delete s.submissions;
    expect(() => compareReports([refilter('jobs'), changed])).toThrow(/recording 2.*submissions missing/);
  });

  it.each([
    ['sync', 'success'],
    ['sync', 'failed'],
    ['in-thread', 'success'],
    ['in-thread', 'failed'],
    ['in-thread', 'load'],
  ])('checks local startup and execution on one clock for %s %s', (path, outcome) => {
    const report = localAttempt(path, outcome);
    const bad = structuredClone(report);
    const attempt = bad.profile.sample.trace.jobs[0].attempts[0];
    expect(compareReports([report, bad]).pairs).toBe(1);
    if (path === 'sync') {
      attempt.workers = 1;
      expect(() => compareReports([report, bad])).toThrow(/recording 2.*attempts\[0\].workers/);
      attempt.workers = 0;
    }
    const startup = attempt.startupMs;
    attempt.startupMs = outcome === 'load' ? 0 : attempt.endMs - attempt.startMs;
    expect(() => compareReports([report, bad])).toThrow(/recording 2.*startupMs/);
    if (outcome === 'load') return;
    attempt.startupMs = startup;
    attempt.executionMs--;
    expect(() => compareReports([report, bad])).toThrow(/recording 2.*executionMs/);
  });

  it('keeps same-revision cache returns distinct from the stale delivery in upload events', () => {
    const report = opening();
    const trace = report.profile.sample.trace;
    const stale = trace.jobs[0].deliveries[0];
    trace.jobs[0].deliveries.push({
      ...stale,
      index: 1,
      requestedMs: 38,
      deliveredMs: 38,
      firstUploadMs: 38,
      lastUploadMs: 39,
    });
    Object.assign(stale, { firstFrame: null, frameMs: null, frameRevision: null, staleMs: 37 });
    trace.uploads.push({ ...trace.uploads[0], delivery: 1, atMs: 38 });
    trace.summary = summarizeJobs(trace.jobs);
    report.uploads.push({ bytes: 4, atMs: 38, ms: 1 });
    report.knownBytes = 8;
    const { results } = compareReports([report, report]);
    expect(Object.fromEntries(results.map((r) => [r.metric, r.before]))).toMatchObject({
      jobCount: 1,
      jobStale: 1,
      jobDiscarded: 0,
      slowestJobToFrameMs: 2,
      jobUploads: 2,
    });
    trace.uploads[1].delivery = 0;
    expect(() => compareReports([opening(), report])).toThrow(/recording 2.*uploads\[1\].atMs/);
  });

  it('accepts repeated captures with independent ids and separates job stages from the long task gate', () => {
    const reports = [opening(), opening(), opening(), opening()];
    reports[1].profile.bundleSha256 = reports[3].profile.bundleSha256 = digest(6);
    const result = compareReports(reports);
    const values = Object.fromEntries(result.results.map((row) => [row.metric, row.before]));
    expect(result.pairs).toBe(2);
    expect(values).toMatchObject({
      jobCount: 1,
      jobAttempts: 1,
      jobPeak: 1,
      jobQueueMs: 3,
      jobStartupMs: 1,
      jobExecutionMs: 8,
      jobResidualMs: 4,
      jobApplicationMs: 6,
      jobWaitingToApplyMs: 4,
      jobWrapMs: 2,
      jobUploads: 1,
      jobUploadBytes: 4,
      jobOutputTransferBytes: 4,
      jobUploadCpuMs: 1,
      slowestJobToFrameMs: 30,
      afterReplyMs: 23,
      openingSampleMs: 55,
    });
    expect(values.jobDiscardedMs).toBeUndefined();
  });

  it('compares controls without inventing a zero duration for disabled recording', () => {
    const result = compareReports([opening('off'), opening()]);
    expect(result.coverage.map((run) => run.mode)).toEqual(['off', 'events']);
    expect(result.results.some((row) => row.metric === 'openingSampleMs')).toBe(true);
    expect(result.results.some((row) => row.metric === 'jobCount')).toBe(false);
    expect(() => compareReports([opening(), opening(), opening('off'), opening()])).toThrow(/Report 3.*mode/);
  });

  it.each(['events', 'jobs'])('checks 2D job submissions against page calls and bytes for %s', (mode) => {
    const missing = opening(mode);
    missing.uploads = [];
    missing.largestBytes = missing.knownBytes = 0;
    expect(() => compareReports([opening(mode), missing])).toThrow('Invalid job recording 2: uploads.length');
    const tooSmall = opening(mode);
    tooSmall.uploads[0].bytes = tooSmall.largestBytes = tooSmall.knownBytes = 3;
    expect(() => compareReports([opening(mode), tooSmall])).toThrow('Invalid job recording 2: knownBytes');

    const volume = missing;
    volume.profile.sample.trace.jobs[0].kind = 'noise-texture-3d';
    const counts = volume.textureWork.jobs;
    [counts['noise-texture-2d'], counts['noise-texture-3d']] = [
      counts['noise-texture-3d'],
      counts['noise-texture-2d'],
    ];
    const result = compareReports([volume, structuredClone(volume)]);
    expect(result.results.find((row) => row.metric === 'jobUploadBytes').before).toBe(4);
  });

  it.each(['events', 'jobs'])(
    'accepts post-frame reuploads for %s without crediting a partial upload',
    (mode) => {
      const restored = opening(mode);
      restored.profile.sample = sample(mode, false, true);
      restored.uploads.push({ bytes: 4, atMs: 50, ms: 1 });
      restored.knownBytes = 8;
      const result = compareReports([restored, structuredClone(restored)]);
      expect(result.results.find((row) => row.metric === 'jobUploads').before).toBe(2);
      const delivery = restored.profile.sample.trace.jobs[0].deliveries[0];
      expect(delivery.lastUploadAtFrameMs).toBe(36);
      delivery.frameMs = 35.55;
      expect(() => compareReports([opening(mode), restored])).toThrow(/recording 2.*frameMs/);
    }
  );

  it('checks the last submission preceding a draw against the events on either side', () => {
    const restored = opening();
    restored.profile.sample = sample('events', false, true);
    restored.uploads.push({ bytes: 4, atMs: 50, ms: 1 });
    restored.knownBytes = 8;
    const use = restored.profile.sample.trace.jobs[0].deliveries[0];
    use.frameMs = 50.5;
    expect(() => compareReports([opening(), restored])).toThrow(/recording 2.*uploads\[1\].atMs/);
  });

  it('accepts an abandoned upload only after its final call and before a first frame', () => {
    const dropped = opening();
    const trace = dropped.profile.sample.trace;
    const use = trace.jobs[0].deliveries[0];
    use.staleMs = 39;
    expect(() => compareReports([opening(), dropped])).toThrow(/recording 2.*staleMs/);
    use.firstFrame = use.frameRevision = use.frameMs = null;
    trace.summary = summarizeJobs(trace.jobs);
    const result = compareReports([dropped, structuredClone(dropped)]);
    expect(result.results.find((row) => row.metric === 'jobDiscardedMs').before).toBe(8);
    use.staleMs = 35;
    expect(() => compareReports([opening(), dropped])).toThrow(/recording 2.*staleMs/);
  });

  it.each([
    ['opening', opening],
    ['edits', edits],
  ])('checks causal frame time and revision for %s', (_, report) => {
    const bad = report();
    const use = bad.profile.sample.trace.jobs[0].deliveries[0];
    use.frameMs = use.lastUploadMs - 0.45;
    expect(() => compareReports([report(), bad])).toThrow(/recording 2.*frameMs/);
    use.frameMs = use.lastUploadMs;
    use.frameRevision = bad.profile.sample.revision + 19;
    expect(() => compareReports([report(), bad])).toThrow(/recording 2.*frameRevision/);
    use.frameRevision = use.revision - 1;
    expect(() => compareReports([report(), bad])).toThrow(/recording 2.*frameRevision/);
    use.frameRevision = use.revision;
    expect(compareReports([report(), bad]).pairs).toBe(1);
  });

  it('checks revisions against each save, even when the last revision would allow it', () => {
    const bad = edits();
    const { samples, sample } = bad.profile;
    sample.revision = sample.trace.revision = 4;
    samples[1].revision = 4;
    samples[0].atMs = 42;
    samples[0].jobIds.push(samples[1].jobIds.pop());
    bad.edits[0].timing.startMs = 43;
    bad.edits[0].timing.screenshotMs = 9;
    sample.trace.jobs[0].deliveries[0].frameRevision = 3;
    expect(() => compareReports([edits(), bad])).toThrow(/recording 2.*samples\[0\].frameRevision/);
  });

  it.each([
    ['roundTripMs', 9],
    ['roundTripMs', 'broken'],
    ['writeToMessage', { minMs: 0, maxMs: 3 }],
    ['writeToReady', { minMs: 0, maxMs: 45 }],
  ])('rejects desktop timing %s = %j on web', (key, value) => {
    const report = edits('events');
    const changed = structuredClone(report);
    changed.edits[0].timing[key] = value;
    expect(() => compareReports([report, changed])).toThrow(`edits[0].timing.${key}`);
  });

  it.each(['screenshotMs', 'statusClearMs'])('rejects web timing %s on desktop', (key) => {
    const report = desktop(edits('events'));
    const changed = structuredClone(report);
    changed.edits[0].timing[key] = 45;
    expect(() => compareReports([report, changed])).toThrow(`edits[0].timing.${key}`);
  });

  it.each([
    [0, 3],
    [0, 1e6],
    [1, 43.1],
  ])('rejects a web save when applyMs[%i] = %f overruns it', (i, duration) => {
    const bad = edits();
    bad.edits[0].timing.applyMs[i] = duration;
    expect(() => compareReports([edits(), bad])).toThrow(`Invalid web report 2: applyMs[${i}]`);
  });

  it.each(['off', 'events'])(
    'compares web status clearance independently of draws with recording %s',
    (mode) => {
      const before = edits('off');
      const after = edits(mode);
      before.edits[0].timing.statusClearMs = 45;
      after.edits[0].timing.statusClearMs = 3;
      const { results } = compareReports([before, after]);
      const series = (name) => results.find((row) => row.metric === name)?.series;
      expect(series('writeToStatusClearMs')).toEqual([45, 3]);
      expect(series('lastWriteToStatusClearMs')).toEqual([43, 1]);
      expect(series('writeToScreenshotMs')).toEqual([45, 45]);
      expect(series('writeToLastJobFrameMs')).toBeUndefined();
    }
  );

  it('compares only status timings observed in every run for an edit, including a genuine zero', () => {
    const reports = Array.from({ length: 4 }, () => refilter('events'));
    for (const [index, { edits }] of reports.entries()) {
      edits[0].timing.statusClearMs = index;
      edits[0].timing.applyMs = [0];
      if (index < 3) edits[1].timing.statusClearMs = index === 1 ? null : 20;
    }
    const { results } = compareReports(reports);
    expect(results.filter((row) => row.metric.includes('StatusClear'))).toEqual([
      expect.objectContaining({ label: 'show', metric: 'writeToStatusClearMs', series: [0, 1, 2, 3] }),
    ]);
    expect(
      results.find((row) => row.label === 'show' && row.metric === 'writeToLastJobFrameMs')
    ).toBeDefined();
  });

  it.each([-1, 0, 1, 2.99, 45.01, NaN, Infinity, '3', false])(
    'rejects an invalid web statusClearMs of %s even when the control has none',
    (value) => {
      const bad = edits('off');
      bad.edits[0].timing.statusClearMs = value;
      expect(() => compareReports([edits('off'), bad])).toThrow(/web report 2.*statusClearMs/);
    }
  );

  it('accepts a real empty sample and rejects missing, disabled or silently dropped traces', () => {
    const empty = opening('jobs', true);
    expect(compareReports([empty, empty]).results.find((row) => row.metric === 'jobCount').before).toBe(0);
    const missing = opening('jobs', true);
    delete missing.profile;
    expect(() => compareReports([empty, missing])).toThrow(/report 2|recording 2/);
    const dropped = opening('jobs');
    dropped.profile.sample = empty.profile.sample;
    expect(() => compareReports([opening('jobs'), dropped])).toThrow(/recording 2.*replies/);
  });

  it.each([
    ['sample.trace.version', (p) => (p.sample.trace = null)],
    ['sample.gpu', (p) => (p.sample.gpu = null)],
    ['sample.trace.overflow', (p) => (p.sample.trace.overflow = 1)],
    ['sample.trace.revision', (p) => p.sample.revision++],
    ['sample.trace.uploads', (p) => (p.sample.trace.uploads = [])],
    ['summary.executionMs', (p) => p.sample.trace.summary.executionMs++],
    ['jobs[0].kind', (p) => (p.sample.trace.jobs[0].kind = 'other')],
    ['jobs[0].queueMs', (p) => (p.sample.trace.jobs[0].queueMs = null)],
    ['jobs[0].attempts[0].executionMs', (p) => (p.sample.trace.jobs[0].attempts[0].executionMs = null)],
    ['jobs[0].deliveries[0].requestedMs', (p) => (p.sample.trace.jobs[0].deliveries[0].requestedMs = 1e6)],
    ['jobs[0].deliveries[0].frameMs', (p) => (p.sample.trace.jobs[0].deliveries[0].frameMs = 1e6)],
    ['uploads[0].job/view/revision', (p) => p.sample.trace.uploads[0].view++],
    ['uploads[0].job/view/revision', (p) => p.sample.trace.uploads[0].revision++],
    ['uploads[0].atMs', (p) => (p.sample.trace.uploads[0].atMs = 1e6)],
    ['sample.trace.uploads totals', (p) => p.sample.trace.uploads[0].bytes++],
  ])('rejects broken %s and identifies its run', (key, breakProfile) => {
    const bad = opening();
    breakProfile(bad.profile);
    expect(() => compareReports([opening(), bad])).toThrow('Invalid job recording 2: ' + key);
  });

  it('uses save windows when the scene revision stays the same, excluding screenshot cost', () => {
    const { results } = compareReports([edits(), edits()]);
    const burst = Object.fromEntries(
      results.filter((row) => row.label === 'burst').map((row) => [row.metric, row.before])
    );
    expect(burst).toMatchObject({
      writeToScreenshotMs: 45,
      writeToFirstJobFrameMs: 33,
      writeToLastJobFrameMs: 33,
      lastWriteToLastJobFrameMs: 31,
      jobCount: 1,
    });
    expect(results.find((row) => row.metric === 'jobCount' && row.label === 'Opening').before).toBe(0);
  });

  it('uses a desktop clock bound for results on either side of the last write', () => {
    const report = desktop(edits());
    const { results } = compareReports([report, report]);
    expect(Object.fromEntries(results.map((r) => [r.metric, r.before]))).toMatchObject({
      writeToFirstJobFrameMinMs: 29,
      writeToFirstJobFrameMaxMs: 33,
      lastWriteToLastJobFrameMinMs: 27,
      lastWriteToLastJobFrameMaxMs: 31,
    });
  });

  it.each(['events', 'jobs'])('checks the first desktop notification before %s work', (mode) => {
    const valid = desktop(edits(mode));
    for (const received of [3.1, 34]) {
      const late = desktop(edits(mode), received);
      expect(() => compareReports([valid, late])).toThrow(/recording 2.*jobIds window/);
    }
    for (const hidden of [false, true]) {
      const revealed = desktop(refilter(mode, hidden), 15);
      expect(compareReports([revealed, revealed]).pairs).toBe(1);
      const late = desktop(refilter(mode, hidden), 20.1);
      expect(() => compareReports([revealed, late])).toThrow(/recording 2.*window/);
    }
  });

  it.each(['events', 'jobs'])('checks the opening clock even without opening jobs in %s', (mode) => {
    for (const replay of [edits(mode), desktop(edits(mode))]) {
      replay.profile.samples[0].atMs = replay.profile.sample.trace.startMs;
      expect(compareReports([replay, replay]).pairs).toBe(1);
      replay.profile.samples[0].atMs = 0;
      expect(() => compareReports([replay, replay])).toThrow(/recording 1.*samples\[0\]/);
    }
  });

  it.each(['events', 'jobs', 'off'])('bounds single and burst desktop writes by the %s sample', (mode) => {
    for (const offsets of [[0], [0, 2], [0, 0, 12]]) {
      const replay = edits(mode);
      replay.edits[0].timing.writeOffsetsMs = offsets;
      const report = desktop(replay);
      expect(compareReports([report, report]).pairs).toBe(1);
      report.edits[0].timing.writeMs = 1e6;
      expect(() => compareReports([report, report])).toThrow(/recording 1.*timing.writeMs/);
    }
  });

  it.each(['events', 'jobs'])('requires delivery for the final desktop image before ready in %s', (mode) => {
    const readyAt = (report, now) => {
      const t = report.edits[0].timing;
      const maxMs = now - t.startMs;
      t.writeToReady = { minMs: Math.max(0, maxMs - t.roundTripMs), maxMs };
      t.messageToReadyMs = maxMs - t.writeToMessage.maxMs;
    };
    const valid = desktop(edits(mode));
    // The first observed submission and draw can be later than the readiness signal.
    readyAt(valid, 34);
    expect(compareReports([valid, valid]).pairs).toBe(1);
    const early = structuredClone(valid);
    readyAt(early, 11);
    expect(() => compareReports([valid, early])).toThrow(/recording 2.*timing.writeToReady/);
    const hidden = desktop(refilter(mode));
    readyAt(hidden, 56);
    expect(compareReports([hidden, hidden]).pairs).toBe(1);
    // No frame in this save establishes that this job was required for its final image.
    const use = early.profile.sample.trace.jobs[0].deliveries[0];
    use.frameMs = use.frameRevision = use.firstFrame = null;
    expect(compareReports([early, early]).pairs).toBe(1);
  });

  it.each(['web', 'vscode'])('checks the sequence of frames within each %s view', (host) => {
    for (const mode of ['events', 'jobs']) {
      const replay = (change = {}) => {
        const report = sameFrame(mode);
        const { trace } = report.profile.sample;
        const use = trace.jobs[1].deliveries[0];
        Object.assign(use, change);
        if (trace.uploads) trace.uploads[1].view = use.view;
        return host === 'web' ? report : desktop(report);
      };
      const valid = replay();
      expect(compareReports([valid, structuredClone(valid)]).pairs).toBe(1);
      for (const change of [
        { firstFrame: 8 },
        { firstFrame: 6, frameMs: 39.8 },
        { firstFrame: 8, frameRevision: 3 },
        { view: 0, frameMs: 40.2, frameRevision: 3 },
      ]) {
        const separate = replay(change);
        expect(compareReports([separate, structuredClone(separate)]).pairs).toBe(1);
      }
      for (const [change, field] of [
        [{ frameMs: 40.2 }, 'frameMs'],
        [{ frameRevision: 3 }, 'frameRevision'],
        [{ firstFrame: 8, frameMs: 39.8 }, 'frameMs'],
        [{ firstFrame: 6, frameMs: 40.2 }, 'frameMs'],
        [{ firstFrame: 6, frameRevision: 3 }, 'frameRevision'],
      ]) {
        const bad = replay(change);
        expect(() => compareReports([bad, structuredClone(bad)])).toThrow(
          new RegExp('recording 1.*' + field)
        );
      }
    }
  });

  it.each(['web', 'vscode'])('requires decoded pixels to change from the preceding %s sample', (host) => {
    for (const mode of ['off', 'jobs', 'events']) {
      for (const i of [1, 2]) {
        const report = host === 'web' ? refilter(mode) : desktop(refilter(mode));
        const { samples, fresh } = report.profile;
        expect(compareReports([report, structuredClone(report)]).pairs).toBe(1);
        samples[i].rgbaSha256 = fresh[i - 1].rgbaSha256 = samples[i - 1].rgbaSha256;
        expect(() => compareReports([report, structuredClone(report)])).toThrow(/recording 1.*rgbaSha256/);
      }
    }
  });

  it.each(['web', 'vscode'])('requires replacement bytes and a fresh match in every %s replay', (host) => {
    for (const mode of ['off', 'jobs', 'events']) {
      const report = host === 'web' ? edits(mode) : desktop(edits(mode));
      expect(compareReports([report, report]).pairs).toBe(1);
      const edit = report.edits[0];
      edit.sha256.contents = null;
      edit.freshDiffPixels = null;
      expect(() => compareReports([report, report])).toThrow(/missing input or unverified image/);
    }
  });

  it.each(['web', 'vscode'])('distinguishes a zero-duration %s burst from a single write', (host) => {
    const replay = (offsets) => {
      const report = edits();
      Object.assign(report.edits[0].timing, { writeOffsetsMs: offsets, applyMs: offsets.map(() => 0) });
      return host === 'web' ? report : desktop(report);
    };
    const metrics = (report) => {
      const { results } = compareReports([report, structuredClone(report)]);
      return Object.fromEntries(results.filter((r) => r.label === 'burst').map((r) => [r.metric, r.before]));
    };
    const burst = metrics(replay([0, 0]));
    expect(burst.writeSpanMs).toBe(0);
    if (host === 'web') expect(burst.lastWriteToLastJobFrameMs).toBe(33);
    else expect(burst).toMatchObject({ lastWriteToLastJobFrameMinMs: 29, lastWriteToLastJobFrameMaxMs: 33 });
    expect(Object.keys(metrics(replay([0]))).some((key) => key.startsWith('lastWriteToLastJobFrame'))).toBe(
      false
    );
  });

  it('rejects an edit save attributed to the opening and vice versa', () => {
    const changed = edits();
    const [open, save] = changed.profile.samples;
    open.jobIds.push(save.jobIds.pop());
    expect(() => compareReports([edits(), changed])).toThrow(/recording 2.*jobIds window/);
    open.atMs = 42;
    changed.edits[0].timing.startMs = 43;
    changed.edits[0].timing.screenshotMs = 9;
    save.jobIds.push(open.jobIds.pop());
    expect(() => compareReports([edits(), changed])).toThrow(/recording 2.*jobIds window/);
  });

  it.each([
    ['sample', (r) => r.profile.samples.pop()],
    ['fresh', (r) => (r.profile.fresh[0].rgbaSha256 = digest(2))],
    ['workload', (r) => (r.replaySha256 = digest(5))],
    ['differs', (r) => (r.edits[0].sha256.contents = digest(2))],
    ['differs', (r) => (r.edits[0].sha256.after = digest(2))],
    ['environment', (r) => (r.profile.sample.gpu = 'other')],
  ])('rejects changed %s', (why, change) => {
    const other = edits();
    change(other);
    expect(() => compareReports([edits(), other])).toThrow(new RegExp(why));
  });
});

async function matrix(twoEdits = false) {
  const root = mkdtempSync(join(tmpdir(), 'job-pool-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const manifest = join(root, 'plan.json');
  const output = join(root, 'recordings');
  const project = join(root, 'original');
  mkdirSync(project);
  const scene = 'sample.tscn';
  const file = 'ink.txt';
  const save = (path, value) => writeFileSync(join(root, path), value);
  save(join('original', scene), 'A');
  save(join('original', file), 'B');
  save('previous.txt', 'C');
  save('final.txt', 'D');
  const steps = twoEdits
    ? [
        { label: 'show', file, from: 'previous.txt' },
        { label: 'sampler', file, from: 'final.txt' },
      ]
    : [{ label: 'burst', file, before: [{ from: 'previous.txt', waitMs: 2 }], from: 'final.txt' }];
  writeFileSync(manifest, JSON.stringify({ project: 'original', scene, edits: steps }));
  const { replaySha256 } = await editPlan(manifest, join(root, 'scratch'), output);
  const load = (file) => JSON.parse(readFileSync(join(output, file), 'utf8'));
  const run = vi.fn(({ out, host, width, round }) => {
    mkdirSync(out);
    const report = twoEdits ? refilter('events') : host === 'web' ? edits() : desktop(edits());
    report.replaySha256 = replaySha256;
    for (const [i, step] of steps.entries())
      report.edits[i].sha256.contents = hash('sha256', readFileSync(join(root, step.from)));
    report.profile.sample.trace.policy = jobPolicy(width, 8);
    for (const sample of report.profile.samples)
      sample.memory =
        width === 'auto' && round === 1
          ? null
          : {
              rendererCount: 2,
              peakRendererRssBytes: round * 1024,
            };
    writeFileSync(join(out, 'edits.json'), JSON.stringify(report));
  });
  return { options: { manifest, output, samples: 2 }, run, load, save };
}

describe('job pool width replays', () => {
  it('resumes across old, missing and measured status timings without re-running any samples', async () => {
    const { options, run, load, save } = await matrix();
    const web = { ...options, host: 'web', samples: 1 };
    await measurePool(web, run);
    run.mockClear();
    for (const [width, statusClearMs] of [
      [1, 24],
      [2, null],
      [4, 12],
    ]) {
      const file = `web-1-${width}-1/edits.json`;
      const report = load(file);
      report.edits[0].timing.statusClearMs = statusClearMs;
      save('recordings/' + file, JSON.stringify(report));
    }
    await measurePool({ ...web, resume: true }, run);
    expect(run).not.toHaveBeenCalled();
    const measured = load('web.json').comparisons.filter(({ results }) =>
      results.some(({ metric }) => metric === 'writeToStatusClearMs')
    );
    expect(measured.map(({ width }) => width)).toEqual([4]);
  });

  it.each(['original/sample.tscn', 'original/ink.txt', 'previous.txt', 'final.txt'])(
    'rejects a completed resume after a one-byte change to %s',
    async (path) => {
      const { options, run, load, save } = await matrix();
      await measurePool(options, run);
      const original = load('runs.json');
      run.mockClear();
      await measurePool({ ...options, resume: true }, run);
      save(path, 'X');
      await expect(measurePool({ ...options, resume: true }, run)).rejects.toThrow(/workload/);
      expect(run).not.toHaveBeenCalled();
      expect(load('runs.json')).toEqual(original);
    }
  );

  it('checks final saves before retrying a missing host and accepts the restored inputs', async () => {
    const { options, run, save } = await matrix();
    await expect(
      measurePool(options, (entry) => {
        if (entry.host === 'web') throw new Error('unavailable');
        run(entry);
      })
    ).rejects.toThrow(/unavailable/);
    run.mockClear();
    save('final.txt', 'E');
    await expect(measurePool({ ...options, resume: true }, run)).rejects.toThrow(/workload/);
    expect(run).not.toHaveBeenCalled();
    expect(existsSync(join(options.output, 'web.json'))).toBe(false);
    save('final.txt', 'D');
    await measurePool({ ...options, resume: true }, run);
    expect(run).toHaveBeenCalledTimes(8);
    expect(run.mock.calls.every(([entry]) => entry.host === 'web')).toBe(true);
  });

  it('verifies every saved record before attempting a replacement in an older index', async () => {
    const { options, run, load, save } = await matrix();
    await measurePool(options, run);
    const index = load('runs.json');
    delete index.inputs;
    save('recordings/runs.json', JSON.stringify(index));
    run.mockClear();
    await measurePool({ ...options, resume: true }, run);
    expect(run).not.toHaveBeenCalled();
    rmSync(join(options.output, 'web-1-1-1', 'edits.json'));
    const file = 'vscode-2-auto-1/edits.json';
    const other = load(file);
    other.edits[0].sha256.contents = digest(0);
    save('recordings/' + file, JSON.stringify(other));
    await expect(measurePool({ ...options, resume: true }, run)).rejects.toThrow(/workload/);
    expect(run).not.toHaveBeenCalled();
    expect(load('runs.json')).toEqual(index);
    expect(existsSync(join(options.output, 'vscode.json'))).toBe(false);
  });

  it('stops before publishing a mixed run if a final save changes between hosts', async () => {
    const { options, run, save } = await matrix();
    await expect(
      measurePool(options, (entry) => {
        save('final.txt', entry.host === 'web' ? 'D' : 'X');
        run(entry);
      })
    ).rejects.toThrow(/workload/);
    for (const host of ['web', 'vscode'])
      expect(existsSync(join(options.output, host + '.json'))).toBe(false);
  });

  it('checks the final saves in replay order even when every new width has them swapped', async () => {
    const { options, run, save } = await matrix(true);
    await expect(
      measurePool({ ...options, host: 'web', samples: 1 }, (entry) => {
        save('previous.txt', 'D');
        save('final.txt', 'C');
        run(entry);
      })
    ).rejects.toThrow(/workload/);
    expect(existsSync(join(options.output, 'web.json'))).toBe(false);
  });

  it('retains other launches after failure, alternates order and resumes only the missing sample', async () => {
    const { options, run, load } = await matrix();
    run.mockImplementationOnce(() => {
      throw new Error('failed launch');
    });
    await expect(measurePool(options, run)).rejects.toThrow(/failed launch/);
    expect(run).toHaveBeenCalledTimes(16);
    expect(
      run.mock.calls
        .map(([row]) => row)
        .filter(({ host }) => host === 'web')
        .map((row) => row.width)
    ).toEqual([1, 2, 'auto', 4, 2, 4, 1, 'auto']);
    expect(load('vscode.json').comparisons).toHaveLength(3);
    expect(existsSync(join(options.output, 'web.json'))).toBe(false);
    await measurePool({ ...options, resume: true }, run);
    expect(run).toHaveBeenCalledTimes(17);
    expect(run.mock.calls.at(-1)[0]).toMatchObject({ host: 'web', round: 1, width: 1 });
    const summary = load('web.json');
    expect(summary.images).toEqual([digest(3), digest(4)]);
    expect(summary.comparisons[0]).toMatchObject({ pairs: 2, width: 2 });
    expect(summary.memory[0]).toMatchObject({ measured: 2, medianBytes: 1024, p90Bytes: 2048 });
    expect(summary.memory.at(-1)).toMatchObject({ measured: 1, peakRendererRssBytes: [null, 2048] });
    const retries = load('runs.json').attempts['web-1-1'];
    expect(retries).toMatchObject([{ ok: false }, { ok: true }]);
    for (const { activity } of retries) {
      expect(activity.available).toBeGreaterThan(0);
      expect(activity.wallMs).toBeGreaterThan(0);
    }
    await expect(measurePool({ ...options, resume: true, samples: 3 }, run)).rejects.toThrow(/same plan/);
  });

  it.each([
    ['missing', (path) => rmSync(path)],
    ['truncated', (path) => writeFileSync(path, '{')],
    ['invalid', (path) => writeFileSync(path, '{}')],
  ])('replaces one %s recording on the first resume and keeps the history', async (_, damage) => {
    const { options, run, load } = await matrix();
    await measurePool(options, run);
    const old = load('runs.json').attempts['web-1-2'];
    const desktop = join(options.output, 'vscode.json');
    const modified = statSync(desktop).mtimeMs;
    damage(join(options.output, 'web-1-2-1', 'edits.json'));
    run.mockClear();
    await measurePool({ ...options, resume: true }, run);
    expect(run).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ host: 'web', round: 1, width: 2, out: join(options.output, 'web-1-2-2') })
    );
    expect(load('runs.json').attempts['web-1-2']).toEqual([...old, expect.objectContaining({ ok: true })]);
    expect(load('web.json').comparisons[0].files).toEqual(
      ['web-1-1-1', 'web-1-2-2', 'web-2-1-1', 'web-2-2-1'].map((folder) => join(folder, 'edits.json'))
    );
    expect(statSync(desktop).mtimeMs).toBe(modified);
  });

  it('withdraws only the affected comparison before retrying a lost file, even if the retry fails', async () => {
    const { options, run, load } = await matrix();
    await measurePool(options, run);
    const old = load('runs.json').attempts['web-1-2'];
    const desktop = load('vscode.json');
    const web = join(options.output, 'web.json');
    rmSync(join(options.output, 'web-1-2-1', 'edits.json'));
    const retry = vi.fn(() => {
      expect(existsSync(web)).toBe(false);
      throw new Error('retry failed');
    });
    await expect(measurePool({ ...options, resume: true }, retry)).rejects.toThrow(/retry failed/);
    expect(retry).toHaveBeenCalledOnce();
    expect(load('runs.json').attempts['web-1-2']).toEqual([...old, expect.objectContaining({ ok: false })]);
    expect(existsSync(web)).toBe(false);
    expect(load('vscode.json')).toEqual(desktop);
  });

  it.each([
    ['Build', 'bundleSha256'],
    ['workload', 'replaySha256'],
  ])('withdraws a stale comparison if the saved %s changed', async (reason, key) => {
    const { options, run, load } = await matrix();
    await measurePool(options, run);
    run.mockClear();
    const file = join('web-1-2-1', 'edits.json');
    writeFileSync(join(options.output, file), JSON.stringify({ ...load(file), [key]: digest(0) }));
    await expect(measurePool({ ...options, resume: true }, run)).rejects.toThrow(new RegExp(reason));
    expect(run).not.toHaveBeenCalled();
    expect(existsSync(join(options.output, 'web.json'))).toBe(false);
    expect(load('vscode.json').comparisons).toHaveLength(3);
  });

  it('keeps the high-water mark even if a renderer leaves or the last reading is unavailable', async () => {
    const { options, run, load } = await matrix();
    await measurePool({ ...options, host: 'web' }, (entry) => {
      run(entry);
      const file = join(entry.out, 'edits.json');
      const record = JSON.parse(readFileSync(file));
      record.profile.samples[0].memory = { rendererCount: 3, peakRendererRssBytes: 4096 };
      if (entry.round === 1) record.profile.samples.at(-1).memory = null;
      writeFileSync(file, JSON.stringify(record));
    });
    for (const row of load('web.json').memory)
      expect(row).toMatchObject({ measured: 2, peakRendererRssBytes: [4096, 4096] });
  });

  it.each([
    ['Build', (record) => (record.bundleSha256 = digest(7))],
    ['width', (record) => (record.profile.sample.trace.policy = jobPolicy(4, 8))],
    ['memory', (record) => delete record.profile.samples[0].memory],
    ['differs', (record) => (record.profile.samples[0].rgbaSha256 = digest(6))],
    ['hardwareConcurrency', (record) => (record.profile.sample.trace.policy = jobPolicy(1, 2))],
    ['worker', (record) => (record.profile.sample.trace.jobs = [])],
  ])('refuses a width comparison after changed or missing %s', async (reason, change) => {
    const { options, run } = await matrix();
    const launch = (entry) => {
      run(entry);
      if (entry.width !== 1) return;
      const file = join(entry.out, 'edits.json');
      const record = JSON.parse(readFileSync(file));
      change(record);
      writeFileSync(file, JSON.stringify(record));
    };
    await expect(measurePool({ ...options, host: 'web', samples: 1 }, launch)).rejects.toThrow(
      new RegExp(reason)
    );
    expect(existsSync(join(options.output, 'web.json'))).toBe(false);
  });

  it.each([{ samples: 0 }, { samples: 1.1 }, { host: 'other' }, { port: 65536 }])(
    'rejects invalid replay settings %j',
    async (bad) => {
      const { options, run } = await matrix();
      await expect(measurePool({ ...options, ...bad }, run)).rejects.toThrow(/Usage/);
      expect(run).not.toHaveBeenCalled();
    }
  );
});
