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
const options = { fixture: 'a.tscn', frames: 60 };

function preview({ boundary = 0, inside = 0, available = Infinity } = {}) {
  const events = [];
  let pending;
  vi.stubGlobal('requestAnimationFrame', (tick) => {
    pending = tick;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  function advance() {
    events.push('tick');
    pending();
  }
  const session = {
    send: vi.fn(async (name) => {
      events.push(name);
      for (let i = 0; i < boundary; i++) advance();
      return { profile: { bytes: 600 } };
    }),
    detach: vi.fn(),
  };
  const page = {
    evaluate: vi.fn(async (_fn, args) => {
      events.push(args.gesture.target);
      return true;
    }),
    viewportSize: () => ({ width: 1280, height: 800 }),
    url: () => 'http://localhost/',
    evaluateHandle: async (init) => {
      const clock = init();
      return {
        evaluate: (fn, n) => {
          if (n === options.frames) for (let i = 0; i < inside; i++) advance();
          const answer = fn(clock, n);
          if (n) for (let i = 0; i < Math.min(available, n); i++) advance();
          return answer;
        },
        dispose: vi.fn(),
      };
    },
  };
  const canvas = { evaluate: (fn) => fn({ width: 600, height: 400 }) };
  const context = { newCDPSession: async () => session, close: vi.fn() };
  const diagnostics = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  openFixture.mockResolvedValue({ context, page, diagnostics, canvas });
  shootCanvas.mockResolvedValue(Buffer.from('pixels'));
  return { context, page, session, diagnostics, events };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('recordAllocations', () => {
  it('starts the requested input after the opening capture and before the warmup', async () => {
    const { events, page } = preview();
    const report = await recordAllocations(browser, 'http://localhost', {
      ...options,
      gesture: 'freelook-3d',
    });
    expect(shootCanvas).toHaveBeenCalledBefore(page.evaluate);
    expect(events[0]).toBe('canvas');
    expect(events[1]).toBe('tick');
    const { gesture } = page.evaluate.mock.calls[0][1];
    expect(report.gesture).toEqual({ name: 'freelook-3d', ...gesture });
    expect(report.gesture.heldKeys).toEqual(['KeyW', 'KeyS']);
  });

  it('refuses to sample a missing gesture target as an idle scene', async () => {
    const { context, page, session } = preview();
    page.evaluate.mockResolvedValueOnce(false);
    await expect(
      recordAllocations(browser, 'http://localhost', { ...options, gesture: 'pan-2d' })
    ).rejects.toThrow(/expected .* to drive pan-2d/);
    expect(session.send).not.toHaveBeenCalled();
    expect(context.close).toHaveBeenCalledOnce();
  });

  it('samples only the requested frames after the warmup', async () => {
    const { events } = preview();
    const result = await recordAllocations(browser, 'http://localhost', options);

    expect(events).toEqual([
      ...Array(STEADY_FRAMES).fill('tick'),
      'HeapProfiler.startSampling',
      ...Array(options.frames).fill('tick'),
      'HeapProfiler.stopSampling',
    ]);
    expect(result).toMatchObject({ fixture: 'a.tscn', frames: 60, boundaryFrames: 0, bytesPerFrame: 10 });
  });

  it('counts extra animation frames between the protocol calls', async () => {
    preview({ inside: 15 });

    const result = await recordAllocations(browser, 'http://localhost', options);

    expect(result).toMatchObject({ requestedFrames: 60, frames: 75, bytesPerFrame: 8 });
  });

  it('fails with progress and releases the session if the preview stops painting', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { context, session } = preview({ available: 37 });
    const check = expect(recordAllocations(browser, 'http://localhost', options)).rejects.toThrow(
      'Preview stalled after 37 of 60 animation frames'
    );

    await vi.advanceTimersByTimeAsync(60_000);
    await check;
    expect(vi.getTimerCount()).toBe(0);
    expect(globalThis.cancelAnimationFrame).toHaveBeenCalledOnce();
    expect(session.detach).toHaveBeenCalledOnce();
    expect(context.close).toHaveBeenCalledOnce();
  });

  it('reports ticks that overlap the two sampler commands separately', async () => {
    preview({ boundary: 2 });
    const result = await recordAllocations(browser, 'http://localhost', options);

    expect(result.boundaryFrames).toBe(4);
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
    expect(globalThis.cancelAnimationFrame).toHaveBeenCalledOnce();
    expect(session.detach).toHaveBeenCalledOnce();
    expect(context.close).toHaveBeenCalledOnce();
  });

  it('refuses to report a scene with a render error', async () => {
    const { diagnostics } = preview();
    diagnostics.pageErrors.push('Broken rendering');

    await expect(recordAllocations(browser, 'http://localhost', options)).rejects.toThrow('Broken rendering');
  });
});
