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
export function readJobSample(mode) {
  const scene = globalThis.textscene?.scene;
  const atMs = performance.now();
  const revision = scene?.revision?.();
  const trace = scene?.jobs?.(mode === 'events') ?? null;
  if (
    !Number.isSafeInteger(revision) ||
    (mode === 'off'
      ? trace !== null
      : trace?.version !== 1 ||
        trace.revision !== revision ||
        !Array.isArray(trace.jobs) ||
        trace.summary?.jobs !== trace.jobs.length ||
        (mode === 'events' && !Array.isArray(trace.uploads)))
  )
    throw new Error('Expected a working job recorder matching the selected mode and scene revision');
  return { atMs, timeOrigin: performance.timeOrigin, revision, gpu: gpuName(), trace };

  // A context of its own: a canvas that a render worker holds gives the page none.
  function gpuName() {
    const gl = globalThis.OffscreenCanvas && new globalThis.OffscreenCanvas(1, 1).getContext('webgl2');
    if (!gl) return null;
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const name = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  }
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
