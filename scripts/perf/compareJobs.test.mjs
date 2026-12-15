import { describe, expect, it } from 'vitest';
import { JobRecorder } from '../../packages/textscene-core/src/r3f/frameProfile/jobRecorder.ts';
import { summarizeJobs } from '../../packages/textscene-core/src/r3f/frameProfile/jobSummary.ts';
import { compareReports } from './compare.mjs';

const digest = (digit) => String(digit).repeat(64);
const size = { width: 63, height: 51 };
const build = { cpu: 'cpu', node: '24', bundleSha256: digest(1) };
const probe = { sent: 0, replies: 0, errorReplies: 0, sendFailures: 0 };

function sample(mode = 'events', empty = false, reupload = false) {
  let now = 2;
  const recorder = new JobRecorder(() => 2, { timeOrigin: 500, now: () => now });
  if (!empty) {
    now = 10;
    const trace = recorder.create('noise-texture-2d', {});
    const view = recorder.view();
    const use = recorder.request(trace, view.id, 2, 10);
    now = 13;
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
  return {
    revision: 2,
    atMs: now,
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

function edits(mode = 'events') {
  const last = sample(mode);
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

function sameFrame(mode) {
  const report = edits(mode);
  const { sample, samples } = report.profile;
  const { trace } = sample;
  const second = structuredClone(trace.jobs[0]);
  second.id++;
  Object.assign(second.deliveries[0], { firstUploadMs: 36, lastUploadMs: 37 });
  trace.jobs.push(second);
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

function localAttempt(path, outcome) {
  const report = edits('jobs');
  let now = 2;
  const recorder = new JobRecorder(() => 2, { timeOrigin: 500, now: () => now });
  now = 10;
  const job = recorder.create('noise-texture-3d', {});
  const use = recorder.request(job, recorder.view().id, 2, 10);
  job.start(path, 0);
  now = 10.1;
  if (outcome !== 'load') job.execute();
  now = 24;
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

describe('versioned job report comparison', () => {
  it('requires a request before dispatch in isolated recordings', () => {
    const bad = opening();
    const use = bad.profile.sample.trace.jobs[0].deliveries[0];
    use.requestedMs = use.deliveredMs;
    expect(() => compareReports([opening(), bad])).toThrow(/recording 2.*requestedMs/);
  });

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
    const concurrent = structuredClone(job);
    concurrent.id++;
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
    trace.jobs.push(concurrent);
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
    report.textureWork.jobs[job.kind].sendFailures = local.workers = 0;
    expect(compareReports([report, report]).pairs).toBe(1);
    job.attempts[0].workers = 1;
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

  it('allows compact multi-call ranges to interleave with other jobs', () => {
    const report = sameFrame('jobs');
    const { sample, samples } = report.profile;
    const calls = { uploads: 2, uploadBytes: 8, uploadCpuMs: 2, lastUploadMs: 38 };
    Object.assign(sample.trace.jobs[0].deliveries[0], calls);
    Object.assign(samples[1].submissions[0], calls);
    sample.trace.summary = summarizeJobs(sample.trace.jobs);
    expect(compareReports([report, report]).pairs).toBe(1);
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

  it.each(['events', 'jobs'])('rejects a draw after its opening or final edit sample in %s', (mode) => {
    const report = refilter(mode, false);
    report.profile.samples[0].atMs = 39.9;
    expect(() => compareReports([refilter(mode, false), report])).toThrow(/recording 2.*frameMs window/);
    const edited = edits(mode);
    edited.profile.sample.atMs = edited.profile.samples[1].atMs = 39.9;
    expect(() => compareReports([edits(mode), edited])).toThrow(/recording 2.*frameMs/);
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
    [0, 3],
    [0, 1e6],
    [1, 43.1],
  ])('rejects a web save when applyMs[%i] = %f overruns it', (i, duration) => {
    const bad = edits();
    bad.edits[0].timing.applyMs[i] = duration;
    expect(() => compareReports([edits(), bad])).toThrow(`Invalid web report 2: applyMs[${i}]`);
  });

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
