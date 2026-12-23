import { rendererMemory } from './rendererMemory.mjs';
import { recordPreview } from './recordPreview.mjs';
import { renderThreadParams } from './renderThread.mjs';
import { installTextureWorkProbe, readTextureWorkProbe } from '../e2e/textureWorkProbe.mjs';
import { TEXTURE_WORK_STATUS_TESTID } from '../visual/previewServer.mjs';
import { uploadBytes } from './uploadBytes.mjs';
import { CPU_INTERVAL_US, startTaskProfile } from './taskProfile.mjs';
import {
  enableJobRecording,
  readJobGpu,
  readJobSample,
  webBuild,
  observeWebInputs,
} from './jobRecording.mjs';

/** Installed before navigation. The sampling code runs in the browser with no imports. */
export function installUploadProbe() {
  const gl = globalThis.WebGL2RenderingContext?.prototype;
  if (!gl) return;
  const uploads = [];
  globalThis.__textsceneUploads = uploads;
  const components = new Map([
    [gl.RED, 1],
    [gl.RED_INTEGER, 1],
    [gl.ALPHA, 1],
    [gl.LUMINANCE, 1],
    [gl.DEPTH_COMPONENT, 1],
    [gl.RG, 2],
    [gl.RG_INTEGER, 2],
    [gl.LUMINANCE_ALPHA, 2],
    [gl.RGB, 3],
    [gl.RGB_INTEGER, 3],
    [gl.RGBA, 4],
    [gl.RGBA_INTEGER, 4],
  ]);
  const componentBytes = new Map([
    [gl.BYTE, 1],
    [gl.UNSIGNED_BYTE, 1],
    [gl.SHORT, 2],
    [gl.UNSIGNED_SHORT, 2],
    [gl.HALF_FLOAT, 2],
    [gl.INT, 4],
    [gl.UNSIGNED_INT, 4],
    [gl.FLOAT, 4],
  ]);
  const packedBytes = new Map([
    [gl.UNSIGNED_SHORT_5_6_5, 2],
    [gl.UNSIGNED_SHORT_4_4_4_4, 2],
    [gl.UNSIGNED_SHORT_5_5_5_1, 2],
    [gl.UNSIGNED_INT_2_10_10_10_REV, 4],
    [gl.UNSIGNED_INT_10F_11F_11F_REV, 4],
    [gl.UNSIGNED_INT_5_9_9_9_REV, 4],
    [gl.UNSIGNED_INT_24_8, 4],
    [gl.FLOAT_32_UNSIGNED_INT_24_8_REV, 8],
  ]);

  // Keep only numbers in the binding table so the probe cannot hold a texture alive.
  const units = new WeakMap();
  const ids = new WeakMap();
  let nextId = 1;
  let nextContext = 1;
  function bindings(context) {
    let state = units.get(context);
    if (!state) {
      state = { id: nextContext++, unit: gl.TEXTURE0, byTarget: new Map() };
      units.set(context, state);
    }
    return state;
  }
  const { bindTexture, activeTexture } = gl;
  gl.activeTexture = function (unit) {
    activeTexture.call(this, unit);
    bindings(this).unit = unit;
  };
  gl.bindTexture = function (target, texture) {
    bindTexture.call(this, target, texture);
    const { unit, byTarget } = bindings(this);
    if (!byTarget.has(target)) byTarget.set(target, new Map());
    if (texture && !ids.has(texture)) ids.set(texture, nextId++);
    byTarget.get(target).set(unit, texture ? ids.get(texture) : null);
  };

  for (const method of ['texImage2D', 'texSubImage2D']) {
    const submit = gl[method];
    const sub = method === 'texSubImage2D';
    gl[method] = function (...args) {
      const start = performance.now();
      const result = submit.apply(this, args);
      const ms = performance.now() - start;
      // The short overload takes its extent from a TexImageSource. Offset zero is a real buffer upload.
      const implicit = args.length === (sub ? 7 : 6);
      const pixels = args[implicit ? args.length - 1 : 8];
      if (pixels == null) return result;
      const [target, level] = args;
      const face = target >= gl.TEXTURE_CUBE_MAP_POSITIVE_X && target <= gl.TEXTURE_CUBE_MAP_NEGATIVE_Z;
      const { id: context, unit, byTarget } = bindings(this);
      const texture = byTarget.get(face ? gl.TEXTURE_CUBE_MAP : target)?.get(unit) ?? null;
      const width = implicit
        ? (pixels.videoWidth ?? pixels.naturalWidth ?? pixels.displayWidth ?? pixels.width)
        : args[sub ? 4 : 3];
      const height = implicit
        ? (pixels.videoHeight ?? pixels.naturalHeight ?? pixels.displayHeight ?? pixels.height)
        : args[sub ? 5 : 4];
      const at = implicit ? args.length - 3 : 6;
      const format = args[at],
        type = args[at + 1];
      const bpp = packedBytes.get(type) ?? components.get(format) * componentBytes.get(type);
      const bytes = width * height * bpp;
      uploads.push({
        context,
        texture,
        source: typeof pixels === 'number' ? 'buffer' : ArrayBuffer.isView(pixels) ? 'array' : 'image',
        method,
        target,
        level,
        x: sub ? args[2] : 0,
        y: sub ? args[3] : 0,
        width,
        height,
        format,
        type,
        bytes: Number.isSafeInteger(bytes) ? bytes : null,
        atMs: start,
        ms,
      });
      return result;
    };
  }
}

const PROBES = [[installUploadProbe], [installTextureWorkProbe, TEXTURE_WORK_STATUS_TESTID]];

/** Runs in each thread. */
const readProbe = () => ({ timeOrigin: performance.timeOrigin, uploads: globalThis.__textsceneUploads });

/** One worker can stop before the read, and a job worker of the render worker has no probe. */
async function readWorkerUploads(workers) {
  const probes = await Promise.all(workers.map((worker) => worker.evaluate(readProbe).catch(() => null)));
  const watched = probes.filter((probe) => probe?.uploads);
  if (probes.some(Boolean) && !watched.length)
    throw new Error('Texture upload recording expected its probe in a worker of the page, got none');
  return watched.map((probe, i) => ({ thread: `worker ${i + 1}`, ...probe }));
}

async function readUploads(page, drawingWorkers) {
  const drawn = await page.evaluate(readProbe);
  if (!drawn.uploads) throw new Error('Texture upload recording requires WebGL 2');
  return joinUploads([{ thread: 'page', ...drawn }, ...(await readWorkerUploads(drawingWorkers))]);
}

/** The uploads of `threads` by start time, on the clock of the first, with no id shared by two threads. */
export function joinUploads(threads) {
  const joined = [];
  let [contexts, textures] = [0, 0];
  for (const { thread, timeOrigin, uploads } of threads) {
    // Subtracted first: a time origin holds a time to 0.0002 ms only.
    const clockOffsetMs = timeOrigin - threads[0].timeOrigin;
    const [firstContext, firstTexture] = [contexts, textures];
    for (const upload of uploads) {
      const context = upload.context + firstContext;
      const texture = upload.texture === null ? null : upload.texture + firstTexture;
      contexts = Math.max(contexts, context);
      textures = Math.max(textures, texture ?? 0);
      joined.push({ thread, ...upload, context, texture, atMs: upload.atMs + clockOffsetMs });
    }
  }
  return joined.sort((a, b) => a.atMs - b.atMs);
}

/** Without `renderThread: 'page'` a render worker draws, so the probes run in the page's workers too. */
export async function recordUploads(browser, baseUrl, { fixture, cpu, mode, width, renderThread }) {
  const drawnOn = renderThreadParams(renderThread);
  const options = {
    fixture,
    label: 'texture uploads',
    params: drawnOn,
    initScripts: [...PROBES],
    workerScripts: renderThread ? [] : PROBES,
  };
  if (mode && mode !== 'off') options.initScripts.push([enableJobRecording, width]);
  let finish;
  let workload;
  options.beforeNavigation = async (page) => {
    if (mode) workload = observeWebInputs(page);
    if (cpu) finish = await startTaskProfile(page);
  };
  return recordPreview(browser, baseUrl, options, async ({ page }) => {
    const uploads = await readUploads(page, renderThread ? [] : page.workers());
    const textureWork = await readTextureWorkProbe(page);
    const report = { ...drawnOn, ...uploadBytes(uploads), uploads, textureWork };
    if (cpu) {
      Object.assign(textureWork, await finish(textureWork.longTasks));
      report.cpuIntervalUs = CPU_INTERVAL_US;
    }
    if (mode) {
      const sample = await page.evaluate(readJobSample, mode);
      sample.gpu = await page.evaluate(readJobGpu);
      if (sample.trace && width !== undefined) {
        if (sample.trace.policy?.requested !== width) throw new Error('Incorrect job width in preview');
        sample.memory = await rendererMemory(page);
      }
      report.profile = {
        version: 1,
        mode,
        host: 'web',
        ...webBuild(),
        workloadSha256: await workload(),
        sample,
      };
    }
    return report;
  });
}
