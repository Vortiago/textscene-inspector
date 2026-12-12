import { afterEach, describe, expect, it, vi } from 'vitest';
import { openFixture, shootCanvas } from '../e2e/openFixture.mjs';
import { STEADY_FRAMES } from './steadyWork.mjs';
import { recordAllocations } from './frameAllocations.mjs';

vi.mock('../e2e/openFixture.mjs', () => ({ openFixture: vi.fn(), shootCanvas: vi.fn() }));
vi.mock('../showcase/browser.mjs', () => ({ readRasteriser: async () => ({ renderer: 'test' }) }));
vi.mock('./heapProfile.mjs', () => ({
  allocationReport: async (profile, frames) => ({ bytesPerFrame: profile.bytes / frames }),
}));

const browser = { version: () => '159' };
const options = { fixture: 'a.tscn', frames: 12 };

function preview() {
  const events = [];
  vi.stubGlobal('requestAnimationFrame', (tick) => {
    events.push('tick');
    queueMicrotask(tick);
  });
  const session = {
    send: vi.fn(async (name) => {
      events.push(name);
      return { profile: { bytes: 600 } };
    }),
    detach: vi.fn(),
  };
  const page = {
    viewportSize: () => ({ width: 1280, height: 800 }),
    url: () => 'http://localhost/',
    evaluate: vi.fn((fn, args) => fn(args)),
  };
  const canvas = { evaluate: (fn) => fn({ width: 600, height: 400 }) };
  const context = { newCDPSession: async () => session, close: vi.fn() };
  const diagnostics = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  openFixture.mockResolvedValue({ context, page, diagnostics, canvas });
  shootCanvas.mockResolvedValue(Buffer.from('pixels'));
  return { context, page, session, diagnostics, events };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('recordAllocations', () => {
  it('samples only the requested frames after the warmup', async () => {
    const { events } = preview();
    const result = await recordAllocations(browser, 'http://localhost', options);

    expect(events).toEqual([
      ...Array(STEADY_FRAMES).fill('tick'),
      'HeapProfiler.startSampling',
      ...Array(12).fill('tick'),
      'HeapProfiler.stopSampling',
    ]);
    expect(result).toMatchObject({ fixture: 'a.tscn', frames: 12, bytesPerFrame: 50 });
  });

  it('counts temporary objects collected before the recording ends', async () => {
    const { session } = preview();
    const result = await recordAllocations(browser, 'http://localhost', options);

    expect(session.send).toHaveBeenCalledWith('HeapProfiler.startSampling', {
      samplingInterval: result.samplingIntervalBytes,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
  });

  it('detaches the session when the browser cannot sample', async () => {
    const { context, session } = preview();
    session.send.mockRejectedValueOnce(new Error('No profiler'));

    await expect(recordAllocations(browser, 'http://localhost', options)).rejects.toThrow('No profiler');
    expect(session.detach).toHaveBeenCalledOnce();
    expect(context.close).toHaveBeenCalledOnce();
  });

  it('refuses to report a scene with a render error', async () => {
    const { diagnostics } = preview();
    diagnostics.pageErrors.push('Broken rendering');

    await expect(recordAllocations(browser, 'http://localhost', options)).rejects.toThrow('Broken rendering');
  });
});
