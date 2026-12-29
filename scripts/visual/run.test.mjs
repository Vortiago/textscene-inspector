/**
 * Tests the visual harness without a browser, with `previewServer.mjs` mocked: a `mode: '2d'`
 * scene routes through the canvas2D page and target, and a console error fails a settled capture.
 * The rendered pixels and `previewServer.mjs` itself need a real Chromium with SwiftShader, which
 * `pnpm test:visual` provides.
 */
import { describe, expect, it, vi } from 'vitest';
import { PNG } from 'pngjs';

vi.mock('./previewServer.mjs', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    openScene: vi.fn(),
    showDisplayOverlay: vi.fn(),
    settleCanvas: vi.fn(),
  };
});

import { openScene, settleCanvas } from './previewServer.mjs';
import { captureScene } from './run/sceneCapture.mjs';
import { pixelsMatchBaseline } from './run/baselines.mjs';

/** What `attachDiagnostics` answers for a page that has logged nothing. */
function emptyDiagnostics() {
  return { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [] };
}

function uniformPngBuffer(width, height, [r, g, b, a] = [30, 60, 90, 255]) {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = r;
    png.data[i + 1] = g;
    png.data[i + 2] = b;
    png.data[i + 3] = a;
  }
  return PNG.sync.write(png);
}

describe('captureScene scene options', () => {
  const pageState = { page: { name: 'a-page' }, diagnostics: emptyDiagnostics() };

  function stubHappyCapture() {
    openScene.mockResolvedValue({ target: { screenshot: vi.fn() }, reason: null });
    settleCanvas.mockResolvedValue({ buffer: Buffer.from('captured'), reason: null });
  }

  it('opens a mode: "2d" scene as a 2D scene on the page it is given', async () => {
    stubHappyCapture();
    const scene = { name: 'two-d-scene', file: 'unit-two-d.tscn', mode: '2d' };

    const result = await captureScene(pageState, 'http://localhost:1', scene);

    expect(result.buffer).not.toBeNull();
    expect(openScene).toHaveBeenCalledWith(pageState.page, 'http://localhost:1', 'unit-two-d.tscn', {
      canvas2D: true,
      camera: undefined,
      onSlow: expect.any(Function),
    });
    expect(settleCanvas).toHaveBeenCalledWith(pageState.page, expect.anything(), expect.anything());
  });

  it('opens a timed golden with its clock already pinned for the first draw', async () => {
    stubHappyCapture();
    const scene = { file: 'unit-tile-map-layer-animation.tscn', mode: '2d', shaderTime: 2 };
    await captureScene(pageState, 'http://localhost:1', scene);
    expect(openScene).toHaveBeenLastCalledWith(
      pageState.page,
      'http://localhost:1',
      scene.file,
      expect.objectContaining({ shaderTime: 2 })
    );
  });

  it('opens a scene with no mode field as a 3D scene', async () => {
    stubHappyCapture();
    const scene = { name: 'three-d-scene', file: 'unit-three-d.tscn' };

    await captureScene(pageState, 'http://localhost:1', scene);

    expect(openScene).toHaveBeenCalledWith(pageState.page, 'http://localhost:1', 'unit-three-d.tscn', {
      canvas2D: false,
      camera: undefined,
      onSlow: expect.any(Function),
    });
  });

  it('opens a scene that names a camera through that Camera3D', async () => {
    stubHappyCapture();
    const scene = { name: 'ortho', file: 'unit-ortho.tscn', camera: 'Root/Camera3D' };

    await captureScene(pageState, 'http://localhost:1', scene);

    expect(openScene).toHaveBeenLastCalledWith(pageState.page, 'http://localhost:1', 'unit-ortho.tscn', {
      canvas2D: false,
      camera: 'Root/Camera3D',
      onSlow: expect.any(Function),
    });
  });
});

describe('captureScene settle timeout', () => {
  const pageState = { page: {}, diagnostics: emptyDiagnostics() };

  it('gives each screenshot the time a scene declares in settleTimeout', async () => {
    openScene.mockResolvedValue({ target: { screenshot: vi.fn() }, reason: null });
    settleCanvas.mockResolvedValue({ buffer: Buffer.from('captured'), reason: null });

    await captureScene(pageState, 'http://localhost:1', {
      name: 'game-world',
      file: 'unit-game-world.tscn',
      settleTimeout: 120000,
    });

    expect(settleCanvas).toHaveBeenLastCalledWith(pageState.page, expect.anything(), {
      screenshotTimeout: 120000,
    });
  });

  it("keeps Playwright's default action timeout for a scene that declares none", async () => {
    openScene.mockResolvedValue({ target: { screenshot: vi.fn() }, reason: null });
    settleCanvas.mockResolvedValue({ buffer: Buffer.from('captured'), reason: null });

    await captureScene(pageState, 'http://localhost:1', { name: 'small', file: 'unit-small.tscn' });

    expect(settleCanvas).toHaveBeenLastCalledWith(pageState.page, expect.anything(), {
      screenshotTimeout: undefined,
    });
  });
});

describe('captureScene console-error gate', () => {
  it('fails a scene whose capture logged a console error, even though it settled', async () => {
    openScene.mockResolvedValue({ target: { screenshot: vi.fn() }, reason: null });
    const pageState = { page: {}, diagnostics: emptyDiagnostics() };
    // A pageerror listener fires during the settle, after captureScene has cleared the lists for
    // this scene, as a real page event would.
    settleCanvas.mockImplementation(async () => {
      pageState.diagnostics.pageErrors.push('TypeError: something.broke is not a function');
      return { buffer: Buffer.from('captured'), reason: null };
    });

    const result = await captureScene(pageState, 'http://localhost:1', {
      name: 'noisy-scene',
      file: 'unit-noisy.tscn',
    });

    expect(result.buffer).toBeNull();
    expect(result.reason).toMatch(/something\.broke is not a function/);
  });

  /** A capture that settles while `log` fills the page's lists, as page events would. */
  async function captureLogging(log) {
    openScene.mockResolvedValue({ target: { screenshot: vi.fn() }, reason: null });
    const pageState = { page: {}, diagnostics: emptyDiagnostics() };
    settleCanvas.mockImplementation(async () => {
      log(pageState.diagnostics);
      return { buffer: Buffer.from('captured'), reason: null };
    });
    return captureScene(pageState, 'http://localhost:1', { name: 'fetching-scene', file: 'unit-fetch.tscn' });
  }

  it('names each failed request with its URL and network error (#1302)', async () => {
    const result = await captureLogging((diagnostics) => {
      diagnostics.pageErrors.push('TypeError: Failed to fetch');
      diagnostics.failedRequests.push({
        url: 'http://localhost:1/fixtures/a.png',
        failure: 'net::ERR_CONNECTION_RESET',
      });
    });

    expect(result.reason).toContain(
      'failed request: http://localhost:1/fixtures/a.png (net::ERR_CONNECTION_RESET)'
    );
  });

  it('labels each error as a console error or an uncaught page error (#1302)', async () => {
    const result = await captureLogging((diagnostics) => {
      diagnostics.consoleErrors.push('logged by the app');
      diagnostics.pageErrors.push('TypeError: Failed to fetch');
    });

    expect(result.reason).toContain('console error: logged by the app');
    expect(result.reason).toContain('page error: TypeError: Failed to fetch');
  });

  it('passes a scene whose capture logged no console errors', async () => {
    openScene.mockResolvedValue({ target: { screenshot: vi.fn() }, reason: null });
    settleCanvas.mockResolvedValue({ buffer: Buffer.from('captured'), reason: null });
    const pageState = { page: {}, diagnostics: emptyDiagnostics() };

    const result = await captureScene(pageState, 'http://localhost:1', {
      name: 'quiet-scene',
      file: 'unit-quiet.tscn',
    });

    expect(result.buffer).not.toBeNull();
  });

  it('clears errors left over from a PREVIOUS scene captured on the same page', async () => {
    openScene.mockResolvedValue({ target: { screenshot: vi.fn() }, reason: null });
    settleCanvas.mockResolvedValue({ buffer: Buffer.from('captured'), reason: null });
    const pageState = {
      page: {},
      diagnostics: { ...emptyDiagnostics(), consoleErrors: ['stale error from a previous scene'] },
    };

    const result = await captureScene(pageState, 'http://localhost:1', {
      name: 'next-scene',
      file: 'unit-next.tscn',
    });

    expect(result.buffer).not.toBeNull();
  });
});

describe('captureScene failed requests', () => {
  function pageStateWithFailedRequests(count) {
    const diagnostics = emptyDiagnostics();
    const lost = Array.from({ length: count }, (_, i) => ({
      url: `http://h/chunk-${i}.js`,
      failure: 'net::ERR_FAILED',
    }));
    // A requestfailed listener fires during the open, after captureScene has cleared the lists.
    openScene.mockImplementation(async () => {
      diagnostics.failedRequests.push(...lost);
      return { target: null, reason: 'no canvas' };
    });
    return { page: {}, diagnostics };
  }

  it('names a failed request in the reason of a scene that never opens (error path)', async () => {
    const result = await captureScene(pageStateWithFailedRequests(1), 'http://localhost:1', {
      name: 'lost-chunk',
      file: 'unit-lost.tscn',
    });

    expect(result.reason).toBe('no canvas; failed requests: net::ERR_FAILED http://h/chunk-0.js');
  });

  it('lists the first few failed requests and counts the rest (edge case)', async () => {
    const result = await captureScene(pageStateWithFailedRequests(8), 'http://localhost:1', {
      name: 'lost-textures',
      file: 'unit-lost.tscn',
    });

    expect(result.reason).toMatch(/net::ERR_FAILED http:\/\/h\/chunk-2\.js and 5 more$/);
  });
});

/**
 * `--update` captures every scene, and an unchanged render can re-encode to new PNG bytes, so
 * without this guard the images that moved would hide among rewritten ones.
 */
describe('pixelsMatchBaseline', () => {
  it('sees through an encode that changed the bytes but not the pixels', () => {
    const png = new PNG({ width: 16, height: 16 });
    for (let i = 0; i < png.data.length; i += 4) {
      png.data[i] = (i * 7) % 256;
      png.data[i + 1] = (i * 13) % 256;
      png.data[i + 2] = (i * 29) % 256;
      png.data[i + 3] = 255;
    }
    const original = PNG.sync.write(png);
    // Same pixels, different row filter: a byte compare calls these different files, which is the
    // wrong answer for a baseline.
    const reencoded = PNG.sync.write(PNG.sync.read(original), { filterType: 0 });
    expect(reencoded.equals(original)).toBe(false);
    expect(pixelsMatchBaseline(original, reencoded)).toBe(true);
  });

  it('reports a single changed pixel, so a real move is never skipped', () => {
    const baseline = uniformPngBuffer(8, 8);
    const png = PNG.sync.read(baseline);
    png.data[(4 * 8 + 4) * 4] = 255;
    expect(pixelsMatchBaseline(baseline, PNG.sync.write(png))).toBe(false);
  });

  it('reports a size change rather than comparing mismatched buffers', () => {
    expect(pixelsMatchBaseline(uniformPngBuffer(8, 8), uniformPngBuffer(8, 16))).toBe(false);
  });

  it('writes when there is no baseline to compare against (edge case)', () => {
    expect(pixelsMatchBaseline(null, uniformPngBuffer(8, 8))).toBe(false);
  });

  it('writes when the existing baseline cannot be decoded (error case)', () => {
    // A truncated or non-PNG baseline neither throws mid-run nor counts as a match: anything
    // unprovable gets rewritten.
    expect(pixelsMatchBaseline(Buffer.from('not a png'), uniformPngBuffer(8, 8))).toBe(false);
  });
});
