import { createHash, hash } from 'node:crypto';
import { cpus } from 'node:os';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { WEB_DIST_INDEX } from '../visual/preview/paths.mjs';

export const jobFlags = {
  jobs: { type: 'boolean' },
  'job-events': { type: 'boolean' },
  'job-width': { type: 'string' },
};

/** @canonical validate the job worker width requested for a performance replay */
export function jobWidth(options) {
  const value = options['job-width'];
  if (value === undefined) return 'auto';
  if (!options.jobs) throw new Error('--job-width requires --jobs');
  if (value === 'auto') return value;
  if (!['1', '2', '4'].includes(value)) throw new Error('Expected --job-width auto, 1, 2 or 4');
  return Number(value);
}

/** @canonical the job recording mode requested by the performance commands */
export function recordingMode(options) {
  if (options['job-events'] && !options.jobs) throw new Error('--job-events requires --jobs');
  return options['job-events'] ? 'events' : options.jobs ? 'jobs' : 'off';
}

/** @canonical opt into job timing before the shell mounts its first view */
export function enableJobRecording(width = 'auto') {
  try {
    globalThis.sessionStorage.setItem('tsi.recordJobs', 'true');
    if (width !== 'auto') globalThis.sessionStorage.setItem('tsi.jobWidth', String(width));
  } catch {
    // A VS Code parent frame can lack storage. The preview itself must answer when read.
  }
}

/** @canonical sample a preview's job timeline and active scene revision on its page clock */
export async function readJobSample(mode) {
  const preview = globalThis.textscene;
  const scene = preview?.scene;
  const requestedMs = performance.now();
  const pageRevision = scene?.revision?.();
  const live = mode !== 'off' && typeof preview?.sampleJobs === 'function';
  const { revision, trace } = live
    ? await preview.sampleJobs(mode === 'events')
    : { revision: pageRevision, trace: scene?.jobs?.(mode === 'events') ?? null };
  if (
    !Number.isSafeInteger(pageRevision) ||
    scene !== globalThis.textscene?.scene ||
    scene.revision() !== pageRevision
  )
    throw new Error('Job recorder needs the same live scene throughout the sample');
  if (mode === 'off') {
    if (trace !== null) throw new Error('Job recorder is active during an unprofiled sample');
  } else {
    if (trace?.version !== 1)
      throw new Error(`No active v1 job recorder for ${mode} at revision ${revision}`);
    if (!Number.isSafeInteger(revision) || revision < 0 || trace.revision !== revision)
      throw new Error(`Job recorder returned revision ${trace.revision} for scene revision ${revision}`);
    if (!Array.isArray(trace.jobs) || trace.summary?.jobs !== trace.jobs.length)
      throw new Error('Job recorder returned an incomplete job list');
    if (mode === 'events' && !Array.isArray(trace.uploads))
      throw new Error('Job recorder returned a summary without the requested upload events');
    if (
      live &&
      (trace.timeOrigin !== performance.timeOrigin ||
        !Number.isFinite(trace.endMs) ||
        trace.endMs < requestedMs)
    )
      throw new Error('Job recorder returned a stale snapshot or a different clock');
  }
  // A worker can finish jobs between the page request and the snapshot.
  return { atMs: live ? trace.endMs : requestedMs, timeOrigin: performance.timeOrigin, revision, trace };
}

/** @canonical The GPU that drew the recorded view, read after the last timed sample */
export async function readJobGpu() {
  const devices = await globalThis.textscene?.devices?.();
  if (devices?.length) {
    const names = new Set(devices.map((device) => device.gpu));
    if (names.size > 1) throw new Error('The recorded views used different GPUs');
    return devices[0]?.gpu ?? null;
  }
  // A preview without a registered view can still have a page-owned context.
  const canvas = globalThis.document.querySelector('canvas[data-engine]:not([data-render-thread])');
  const gl = canvas?.getContext('webgl2');
  const debug = gl?.getExtension('WEBGL_debug_renderer_info');
  return gl ? gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) : null;
}

/** @canonical fingerprint the built web preview and its driver machine */
export function webBuild() {
  const directory = join(dirname(WEB_DIST_INDEX), 'assets');
  const digest = createHash('sha256').update(readFileSync(WEB_DIST_INDEX));
  for (const file of readdirSync(directory)
    .filter((file) => /\.(js|css)$/.test(file))
    .sort())
    digest.update(JSON.stringify(file)).update(readFileSync(join(directory, file)));
  return { bundleSha256: digest.digest('hex'), cpu: cpus()[0]?.model, node: process.version };
}

/** @canonical fingerprint the fixture inputs a web preview opened */
export function observeWebInputs(page) {
  const files = new Map();
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (!path.startsWith('/fixtures/') || !response.ok()) return;
    // The static host serves the built app's HTML for a missing resource, which the provider ignores.
    if (response.headers()['content-type']?.includes('text/html')) return;
    files.set(path, response);
  });
  return async () => {
    const digest = createHash('sha256');
    if (!files.size) throw new Error('The preview fetched no fixture inputs');
    for (const path of [...files.keys()].sort()) {
      const bytes = await files.get(path).body();
      digest.update(JSON.stringify([path, hash('sha256', bytes)]));
    }
    return digest.digest('hex');
  };
}
