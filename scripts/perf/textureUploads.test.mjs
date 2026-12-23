import { afterEach, describe, expect, it, vi } from 'vitest';
import { installUploadProbe, joinUploads, recordUploads } from './textureUploads.mjs';
import { readTextureWorkProbe } from '../e2e/textureWorkProbe.mjs';
import { openFixture, shootCanvas } from '../e2e/openFixture.mjs';

vi.mock('../e2e/openFixture.mjs', () => ({ openFixture: vi.fn(), shootCanvas: vi.fn() }));
vi.mock('../e2e/textureWorkProbe.mjs', async (original) => ({
  ...(await original()),
  readTextureWorkProbe: vi.fn(),
}));
vi.mock('../showcase/browser.mjs', () => ({ readRasteriser: async () => ({ renderer: 'WebGL' }) }));

const browser = { version: () => '159' };
const pageThread = { thread: 'page', timeOrigin: 1000 };
const workerThread = { thread: 'worker 1', timeOrigin: 1040 };

const upload = (call) => ({ context: 1, texture: 1, bytes: 4, atMs: 0, ms: 0, ...call });

/** A page or a worker whose clock starts at `timeOrigin`, with what its upload probe recorded. */
const thread = (timeOrigin, uploads) => ({ evaluate: async () => ({ timeOrigin, uploads }) });

const TEXTURE_WORK = { longTasks: [{ startTime: 81, duration: 57 }], workers: 2 };

function openPreview({ page, workers = [] }) {
  readTextureWorkProbe.mockResolvedValue(TEXTURE_WORK);
  const context = { close: vi.fn() };
  const canvas = { evaluate: async (fn) => fn({ width: 20, height: 10 }) };
  const diagnostics = { pageErrors: [], consoleErrors: [] };
  const viewportSize = () => ({ width: 400, height: 300 });
  openFixture.mockResolvedValue({
    context,
    canvas,
    diagnostics,
    page: { ...page, workers: () => workers, viewportSize },
  });
  shootCanvas.mockResolvedValue(Buffer.from('opening'));
  return { context };
}

const openedWith = () => openFixture.mock.calls.at(-1)[2];

function context() {
  const update = vi.fn();
  class GL {
    activeTexture() {}
    bindTexture() {}
    texImage2D(...args) {
      return update.call(this, ...args);
    }
    texSubImage2D(...args) {
      return update.call(this, ...args);
    }
  }
  Object.assign(GL.prototype, {
    TEXTURE_2D: 3553,
    TEXTURE_CUBE_MAP: 34067,
    TEXTURE_CUBE_MAP_POSITIVE_X: 34069,
    TEXTURE_CUBE_MAP_NEGATIVE_Z: 34074,
    TEXTURE0: 33984,
    RGB: 6407,
    RGBA: 6408,
    RED: 6403,
    UNSIGNED_BYTE: 5121,
    HALF_FLOAT: 5131,
    FLOAT: 5126,
    UNSIGNED_SHORT_5_6_5: 33635,
  });
  vi.stubGlobal('WebGL2RenderingContext', GL);
  vi.stubGlobal('__textsceneUploads', undefined);
  installUploadProbe();
  return { gl: new GL(), another: new GL(), update, uploads: globalThis.__textsceneUploads };
}

afterEach(() => vi.unstubAllGlobals());

describe('texture upload recording', () => {
  it('separates image decoding and rendering contexts that use the same target and unit', () => {
    const { gl, another, uploads } = context();
    const target = gl.TEXTURE_2D;
    gl.bindTexture(target, {});
    another.bindTexture(target, {});
    gl.texImage2D(target, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, { width: 2, height: 1 });
    another.texSubImage2D(target, 0, 0, 0, 2, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(8));
    gl.texSubImage2D(target, 0, 0, 0, 2, 1, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    expect(uploads.map(({ context, texture, source }) => [context, texture, source])).toEqual([
      [1, 1, 'image'],
      [2, 2, 'array'],
      [1, 1, 'buffer'],
    ]);
  });

  it('keeps row bands together across texture units, preserving the receiver and array offsets', () => {
    const { gl, update, uploads } = context();
    const data = new Uint8Array(96);
    const band = (y) => [gl.TEXTURE_2D, 0, 0, y, 4, 2, gl.RGBA, gl.UNSIGNED_BYTE, data, 16];
    gl.bindTexture(gl.TEXTURE_2D, {});
    gl.texSubImage2D(...band(0));
    gl.activeTexture(gl.TEXTURE0 + 1);
    gl.bindTexture(gl.TEXTURE_2D, {});
    gl.texSubImage2D(...band(0));
    gl.activeTexture(gl.TEXTURE0);
    gl.texSubImage2D(...band(2));
    expect(update.mock.contexts).toEqual([gl, gl, gl]);
    expect(update).toHaveBeenLastCalledWith(...band(2));
    expect(uploads.map((u) => [u.texture, u.y, u.bytes])).toEqual([
      [1, 0, 32],
      [2, 0, 32],
      [1, 2, 32],
    ]);
    expect(uploads[0].ms).toBeGreaterThanOrEqual(0);
  });

  it('distinguishes empty storage from data at byte offset zero and counts packed pixels once', () => {
    const { gl, uploads } = context();
    gl.bindTexture(gl.TEXTURE_2D, {});
    const shape = [gl.TEXTURE_2D, 0, gl.RGB, 64, 32, 0, gl.RGB, gl.UNSIGNED_SHORT_5_6_5];
    gl.texImage2D(...shape, null);
    gl.texImage2D(...shape, 0);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({ method: 'texImage2D', width: 64, height: 32, bytes: 4096 });
  });

  it('reads implicit image sizes, cube faces and levels independently of the displayed size', () => {
    const { gl, uploads } = context();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, {});
    const image = { width: 20, height: 10, naturalWidth: 4, naturalHeight: 2 };
    gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X, 0, gl.RGBA, gl.RGBA, gl.HALF_FLOAT, image);
    gl.texSubImage2D(gl.TEXTURE_CUBE_MAP_NEGATIVE_Z, 1, 1, 3, gl.RED, gl.FLOAT, image);
    expect(uploads[0]).toMatchObject({ texture: 1, width: 4, height: 2, bytes: 64 });
    expect(uploads[1]).toMatchObject({ texture: 1, x: 1, y: 3, level: 1, bytes: 32 });
  });

  it('keeps unknown formats unpriced and propagates an upload exception without counting the call', () => {
    const { gl, uploads, update } = context();
    const args = [gl.TEXTURE_2D, 1, 2, 3, 4, 6, 123, gl.FLOAT, new Float32Array(24)];
    gl.texSubImage2D(...args);
    update.mockImplementationOnce(() => {
      throw new Error('upload failed');
    });
    expect(() => gl.texSubImage2D(...args)).toThrow('upload failed');
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({ texture: null, bytes: null });
  });

  it('closes the preview and reports missing WebGL 2 instead of recording zero bytes', async () => {
    vi.stubGlobal('WebGL2RenderingContext', undefined);
    vi.stubGlobal('__textsceneUploads', undefined);
    installUploadProbe();
    const { context } = openPreview({ page: thread(0, undefined) });
    await expect(recordUploads({}, 'http://localhost', { fixture: 'a.tscn' })).rejects.toThrow(
      'requires WebGL 2'
    );
    expect(context.close).toHaveBeenCalledOnce();
  });

  it('measures only inside a fresh preview and reports the opening image and every submission', async () => {
    const { context } = openPreview({
      page: thread(0, [upload({ bytes: 12 }), upload({ bytes: 8 }), upload({ bytes: null })]),
    });
    const report = await recordUploads(browser, 'http://localhost', { fixture: 'a.tscn' });
    expect(report).toMatchObject({
      fixture: 'a.tscn',
      browser: '159',
      canvas: { width: 20, height: 10 },
      knownBytes: 20,
      largestBytes: 12,
      unknownCalls: 1,
      textureWork: { longTasks: [{ startTime: 81, duration: 57 }] },
    });
    expect(report.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(report.uploads).toHaveLength(3);
    expect(context.close).toHaveBeenCalledOnce();
  });
});

describe('the threads an upload recording watches', () => {
  it('counts what the render worker uploads and its jobs beside the page', async () => {
    openPreview({
      page: thread(1000, [upload({ bytes: 4, atMs: 90 })]),
      workers: [thread(1040, [upload({ bytes: 16, atMs: 20 })])],
    });
    const report = await recordUploads(browser, 'http://localhost', { fixture: 'a.tscn' });
    expect(openedWith().workerScripts).toEqual(openedWith().initScripts);
    expect(report).toMatchObject({ knownBytes: 20, largestBytes: 16, textureWork: { workers: 2 } });
    expect(report.uploads.map(({ thread, atMs }) => [thread, atMs])).toEqual([
      ['worker 1', 60],
      ['page', 90],
    ]);
  });

  it('leaves out a worker that stopped before the read', async () => {
    const stopped = { evaluate: () => Promise.reject(new Error('Target closed')) };
    openPreview({ page: thread(0, [upload({})]), workers: [stopped] });
    const report = await recordUploads(browser, 'http://localhost', { fixture: 'a.tscn' });
    expect(report.uploads).toHaveLength(1);
  });

  it('leaves out a job worker that the render worker started, which no probe is in', async () => {
    openPreview({
      page: thread(0, []),
      workers: [thread(0, undefined), thread(0, [upload({ bytes: 16 })])],
    });
    const report = await recordUploads(browser, 'http://localhost', { fixture: 'a.tscn' });
    expect(report.uploads).toMatchObject([{ thread: 'worker 1', bytes: 16 }]);
  });

  it('refuses workers without the probe, as their uploads would read as none', async () => {
    openPreview({ page: thread(0, []), workers: [thread(0, undefined)] });
    const recording = recordUploads(browser, 'http://localhost', { fixture: 'a.tscn' });
    await expect(recording).rejects.toThrow('expected its probe in a worker');
  });

  it('draws on the page thread on request and names it in the report', async () => {
    openPreview({ page: thread(0, []) });
    const run = { fixture: 'a.tscn', renderThread: 'page' };
    const report = await recordUploads(browser, 'http://localhost', run);
    expect(openedWith()).toMatchObject({ params: { renderThread: 'page' }, workerScripts: [] });
    expect(report.renderThread).toBe('page');
  });
});

describe('joinUploads', () => {
  it('gives each context and texture an id of its own across the threads', () => {
    const page = { ...pageThread, uploads: [upload({ context: 2, texture: 5 })] };
    const worker = { ...workerThread, uploads: [upload({ context: 1, texture: 1, atMs: 3 })] };
    expect(joinUploads([page, worker]).map(({ context, texture }) => [context, texture])).toEqual([
      [2, 5],
      [3, 6],
    ]);
  });

  it('keeps an upload with no texture bound as null', () => {
    const page = { ...pageThread, uploads: [upload({ texture: 2 })] };
    const worker = { ...workerThread, uploads: [upload({ texture: null, atMs: 1 })] };
    expect(joinUploads([page, worker])[1].texture).toBeNull();
  });

  it('keeps the gap between two calls of a worker to the last digit (edge case)', () => {
    const uploads = [upload({ atMs: 0.1, ms: 0.2 }), upload({ atMs: 0.30000000000000004 })];
    const page = { ...pageThread, timeOrigin: 1797962126066.7, uploads: [] };
    const worker = { ...workerThread, timeOrigin: 1797962126166.9, uploads };
    const [first, second] = joinUploads([page, worker]);
    expect(second.atMs - first.atMs).toBeCloseTo(0.2, 9);
  });
});
