import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProfilerTrace } from './functionTimes';
import { startFunctionSampling } from './sampleFunctions';

const SCRIPT = 'https://preview.example/assets/index-abc.js';

const RECORDED = { frameMs: 10, frames: 120, lastFrameAt: 0 };

const TRACE: ProfilerTrace = {
  resources: [SCRIPT],
  frames: [{ name: 'a', resourceId: 0, line: 1, column: 13 }],
  stacks: [{ frameId: 0 }],
  samples: [{ timestamp: 0, stackId: 0 }],
};

/** A browser profiler that samples every 10 ms and stops with `TRACE`. */
class FakeProfiler {
  readonly sampleInterval = 10;
  stop = () => Promise.resolve(TRACE);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('startFunctionSampling', () => {
  it('names each sampled function through the source map beside its script', async () => {
    vi.stubGlobal('Profiler', FakeProfiler);
    vi.stubGlobal('location', new URL('https://preview.example/?fixture=a.tscn'));
    const map = { sources: ['../../src/lights.ts'], names: ['renderLights'], mappings: 'UAIEA' };
    vi.stubGlobal('fetch', async (url: string) =>
      url === `${SCRIPT}.map` ? new Response(JSON.stringify(map)) : new Response('', { status: 404 })
    );
    const times = await startFunctionSampling().end(RECORDED);
    expect(times).toMatchObject({
      functions: [{ name: 'renderLights', source: 'src/lights.ts:5', selfMs: 10 }],
    });
  });

  it("reads no source map of another site's script (edge case)", async () => {
    vi.stubGlobal('Profiler', FakeProfiler);
    vi.stubGlobal('location', new URL('https://elsewhere.example/'));
    const fetched: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => (fetched.push(url), new Response('', { status: 404 })));
    await startFunctionSampling().end(RECORDED);
    expect(fetched).toEqual([]);
  });

  it('keeps the minified names when the source map does not load (edge case)', async () => {
    vi.stubGlobal('Profiler', FakeProfiler);
    vi.stubGlobal('location', new URL('https://preview.example/'));
    const fetched: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => (fetched.push(url), new Response('', { status: 404 })));
    const times = await startFunctionSampling().end(RECORDED);
    expect(fetched).toEqual([`${SCRIPT}.map`]);
    expect(times).toMatchObject({ functions: [{ name: 'a', source: 'index-abc.js:1:13' }] });
  });

  it('reads no map for the page itself or a module the dev server serves with a query (edge case)', async () => {
    const pageAndModule = {
      ...TRACE,
      resources: ['https://preview.example/?fixture=a.tscn', 'https://preview.example/src/main.tsx?t=1'],
    };
    vi.stubGlobal(
      'Profiler',
      class extends FakeProfiler {
        override stop = () => Promise.resolve(pageAndModule);
      }
    );
    vi.stubGlobal('location', new URL('https://preview.example/'));
    const fetched: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => (fetched.push(url), new Response('', { status: 404 })));
    await startFunctionSampling().end(RECORDED);
    expect(fetched).toEqual([]);
  });

  it('stops the profiler without reading a map when the run is cancelled (error case)', async () => {
    let stops = 0;
    vi.stubGlobal(
      'Profiler',
      class extends FakeProfiler {
        override stop = () => (stops++, Promise.resolve(TRACE));
      }
    );
    const fetched: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => (fetched.push(url), new Response('', { status: 404 })));
    startFunctionSampling().cancel();
    await Promise.resolve();
    expect([stops, fetched]).toEqual([1, []]);
  });

  it('keeps the minified names when the file beside a script is not a source map (edge case)', async () => {
    vi.stubGlobal('Profiler', FakeProfiler);
    vi.stubGlobal('location', new URL('https://preview.example/'));
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ page: 'index.html' })));
    const times = await startFunctionSampling().end(RECORDED);
    expect(times).toMatchObject({ functions: [{ name: 'a', source: 'index-abc.js:1:13' }] });
  });

  it('says why a profile that does not read gives no function times (error case)', async () => {
    vi.stubGlobal(
      'Profiler',
      class {
        readonly sampleInterval = 10;
        stop = () => Promise.reject(new Error('the profiler was already stopped'));
      }
    );
    expect(await startFunctionSampling().end(RECORDED)).toEqual({
      unavailableReason: 'the profile did not read: the profiler was already stopped',
    });
  });

  it('says why a browser without the sampling profiler gives no function times (edge case)', async () => {
    vi.stubGlobal('Profiler', undefined);
    expect(await startFunctionSampling().end(RECORDED)).toEqual({
      unavailableReason: 'this browser has no JS Self-Profiling API (Chrome and Edge have it)',
    });
  });

  it('says why a render worker gives no function times (edge case)', async () => {
    vi.stubGlobal('Profiler', undefined);
    vi.stubGlobal('document', undefined);
    expect(await startFunctionSampling().end(RECORDED)).toEqual({
      unavailableReason: 'a render worker draws the view, and Chrome gives a worker no JS Self-Profiling API',
    });
  });

  it('says why a page that may not profile gives no function times (error case)', async () => {
    vi.stubGlobal(
      'Profiler',
      class {
        constructor() {
          throw new Error('Document-Policy js-profiling is not set');
        }
      }
    );
    expect(await startFunctionSampling().end(RECORDED)).toEqual({
      unavailableReason: 'the page may not profile: Document-Policy js-profiling is not set',
    });
  });
});
