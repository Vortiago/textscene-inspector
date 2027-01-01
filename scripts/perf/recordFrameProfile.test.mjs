import { afterEach, describe, expect, it, vi } from 'vitest';
import { flipDisplayToggle } from '../e2e/displayMenu.mjs';
import { openTimedFixture, RECORD_TIMEOUT_MS } from '../e2e/performanceRunScenario.mjs';
import { IN_GAME_BUTTON } from '../e2e/inGameScenario.mjs';
import { PERFORMANCE_TESTIDS, viewStillOpening } from '../visual/previewServer.mjs';
import { recordFrameProfile, slowestPanelMs } from './recordFrameProfile.mjs';
import { STEADY_FRAMES } from './steadyWork.mjs';

vi.mock('../visual/previewServer.mjs', async (original) => ({
  ...(await original()),
  viewStillOpening: vi.fn(),
}));
vi.mock('../e2e/performanceRunScenario.mjs', async (original) => ({
  ...(await original()),
  openTimedFixture: vi.fn(),
}));
vi.mock('../e2e/displayMenu.mjs', () => ({ flipDisplayToggle: vi.fn() }));

const browser = { version: () => 'test' };
const fixture = 'dir/particles.tscn';
const frames = 90;

function preview(views, pressed = 'true', intervals = ['16 ms']) {
  const click = vi.fn();
  const close = vi.fn();
  const waits = [];
  const panels = intervals.map((interval) => {
    const textContent = ({ timeout } = {}) => {
      waits.push(timeout);
      return interval;
    };
    return { getByTestId: (id) => (id === PERFORMANCE_TESTIDS.frameMs ? { textContent } : null) };
  });
  const page = {
    getByTestId: (id) =>
      id === PERFORMANCE_TESTIDS.overlay ? { first: () => ({ waitFor: vi.fn() }), all: () => panels } : null,
    getByRole: vi.fn(() => ({ click, getAttribute: (name) => (name === 'aria-pressed' ? pressed : null) })),
    evaluate: (read, arg) => read(arg),
  };
  const diagnostics = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  openTimedFixture.mockResolvedValue({ page, context: { close }, diagnostics });
  const profile = vi
    .fn()
    .mockResolvedValueOnce([{ frames: STEADY_FRAMES }])
    .mockResolvedValue(views);
  vi.stubGlobal('textscene', { profile });
  return { click, close, page, profile, diagnostics, waits };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('slowestPanelMs', () => {
  it('uses the longest interval across the views of a work budget', async () => {
    const { page } = preview([], 'true', ['16 ms', '3516.5 ms', '28 ms']);
    expect(await slowestPanelMs(page)).toBe(3516.5);
  });
});

describe('recordFrameProfile', () => {
  it('allows each panel a full recording window to publish its first interval', async () => {
    const { waits } = preview([{ frames }, { frames }], 'true', ['16 ms', '3516.5 ms']);
    await recordFrameProfile(browser, 'url', { fixture, frames });
    expect(waits).toEqual([RECORD_TIMEOUT_MS, RECORD_TIMEOUT_MS]);
  });

  it.each(['first', 'last'])(
    'paces warm-up, frames and draws when the slowest view comes %s',
    async (order) => {
      vi.useFakeTimers();
      try {
        const views = (slow, fast) => (order === 'first' ? [slow, fast] : [fast, slow]);
        const { profile } = preview([], 'true', views('1900 ms', '16 ms'));
        const frames = 120;
        const slowViews =
          (frameMs) =>
          ({ frames, draws }) => {
            const view = { frames, ...(draws && { draws: [] }) };
            const result = views({ ...view, frameMs }, { ...view, frameMs: 16 });
            return new Promise((resolve) => setTimeout(resolve, frameMs * frames, result));
          };
        profile
          .mockReset()
          .mockImplementationOnce(slowViews(3516.5))
          .mockImplementationOnce(slowViews(5500))
          .mockImplementationOnce(slowViews(14_500));
        const run = recordFrameProfile(browser, 'url', { fixture, frames, draws: true });
        const completed = expect(run).resolves.toMatchObject({
          views: [{ frames }, { frames }],
          drawViews: [{ frames }, { frames }],
        });
        await Promise.all([vi.runAllTimersAsync(), completed]);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it('closes the browser context when a page stops responding after warm-up', async () => {
    vi.useFakeTimers();
    try {
      const { profile, close } = preview([]);
      profile.mockReturnValueOnce(new Promise(() => {}));
      const run = recordFrameProfile(browser, 'url', { fixture, frames });
      const failed = expect(run).rejects.toThrow(`Timed out recording ${frames} frames`);
      await Promise.all([vi.runAllTimersAsync(), failed]);
      expect(close).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('records the draws after the frame window at the requested size', async () => {
    const cpuFrames = {
      startMs: Array.from({ length: frames }, (_, i) => 16 * i),
      durationMs: Array(frames).fill(10),
    };
    const views = [{ frames, fps: 60, cpuFrames }];
    const { profile } = preview(views);
    const drawViews = [{ frames, fps: 42, draws: [{ step: 'Shadows' }] }];
    profile.mockResolvedValueOnce(views).mockResolvedValueOnce(drawViews);
    const viewport = { width: 2020, height: 1080 };
    const result = await recordFrameProfile(browser, 'url', {
      fixture,
      frames,
      inGame: false,
      viewport,
      deviceScaleFactor: 1.9,
      cpuFrames: true,
      draws: true,
    });
    expect(openTimedFixture).toHaveBeenCalledWith(
      browser,
      'url',
      expect.objectContaining({
        viewport,
        deviceScaleFactor: 1.9,
      })
    );
    expect(profile).toHaveBeenNthCalledWith(2, { frames, cpuFrames: true, waitForGpu: true });
    expect(profile).toHaveBeenLastCalledWith({ frames, draws: 'only', waitForGpu: true });
    expect(result).toMatchObject({ views, drawViews });
  });

  it('rejects a partial draw window even when the frame window completed', async () => {
    const { profile } = preview([{ frames }]);
    profile.mockResolvedValueOnce([{ frames }]).mockResolvedValueOnce([{ frames: frames - 1, draws: [] }]);
    await expect(recordFrameProfile(browser, 'url', { fixture, frames, draws: true })).rejects.toThrow(
      /draw/
    );
  });

  it('rejects a complete second window with missing draw timings', async () => {
    preview([{ frames }]);
    await expect(recordFrameProfile(browser, 'url', { fixture, frames, draws: true })).rejects.toThrow(
      /draw/
    );
  });

  it('rejects draw timings after a resize between windows', async () => {
    const views = [{ frames, device: { canvas: { width: 800 } } }];
    const drawView = { device: { canvas: { width: 799 } } };
    const { profile } = preview(views);
    profile.mockResolvedValueOnce(views).mockResolvedValueOnce([{ ...drawView, frames, draws: [] }]);
    await expect(recordFrameProfile(browser, 'url', { fixture, frames, draws: true })).rejects.toThrow(
      /view/
    );
  });

  it('opens In-game before warming, then returns all measured views', async () => {
    const views = [{ frames, timings: { particleStepsPerFrame: 1 } }, { frames }];
    const { page, click, profile, close } = preview(structuredClone(views));
    const options = { fixture, inGame: true, renderThread: 'page', frames };
    const result = await recordFrameProfile(browser, 'url', options);
    expect(openTimedFixture).toHaveBeenCalledWith(browser, 'url', {
      fixture,
      params: { renderThread: 'page' },
    });
    expect(page.getByRole).toHaveBeenCalledWith('button', { name: IN_GAME_BUTTON });
    expect(click).toHaveBeenCalledBefore(viewStillOpening);
    expect(flipDisplayToggle).not.toHaveBeenCalled();
    expect(profile.mock.calls).toEqual([[{ frames: STEADY_FRAMES }], [{ frames, waitForGpu: true }]]);
    expect(result.views).toEqual(views);
    expect(result).toMatchObject({ ...options, playShaders: true, browser: 'test', warmup: STEADY_FRAMES });
    expect(close).toHaveBeenCalledOnce();
  });

  it.each([{ pressed: 'false' }, { pressed: null }, { pressed: 'false', from: 'opening.tscn' }])(
    'reports the scene that did not enter In-game before warming, %j',
    async ({ pressed, from }) => {
      const { profile, close } = preview([{ frames }], pressed);
      await expect(
        recordFrameProfile(browser, 'url', { fixture, from, frames, inGame: true })
      ).rejects.toThrow(`[${from ?? fixture}] expected the In-game view to be active`);
      expect(profile).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledOnce();
    }
  );

  it('plays shaders in the editor when requested', async () => {
    const { page, click, profile } = preview([{ frames }]);
    await recordFrameProfile(browser, 'url', { fixture, frames, playShaders: true });
    expect(click).not.toHaveBeenCalled();
    expect(flipDisplayToggle).toHaveBeenCalledWith(page, 'Play shaders');
    expect(flipDisplayToggle).toHaveBeenCalledBefore(profile);
  });

  it('enters In-game on the opening scene and stops there if it never settles', async () => {
    const { click, close, profile } = preview([{ frames }]);
    const from = 'opening.tscn';
    viewStillOpening.mockResolvedValueOnce('still loading');
    await expect(recordFrameProfile(browser, 'url', { fixture, from, frames, inGame: true })).rejects.toThrow(
      '[opening.tscn] still loading'
    );
    expect(openTimedFixture).toHaveBeenCalledWith(browser, 'url', expect.objectContaining({ fixture: from }));
    expect(click).toHaveBeenCalledBefore(viewStillOpening);
    expect(profile).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it('attributes an opening error to the scene that logged it before recording the next one', async () => {
    const { diagnostics, close, profile } = preview([{ frames }]);
    diagnostics.pageErrors.push('texture missing');
    await expect(recordFrameProfile(browser, 'url', { fixture, from: 'bad.tscn', frames })).rejects.toThrow(
      '[bad.tscn] page error: texture missing'
    );
    expect(profile).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it.each([[], [{ frames: 89 }], [{ frames }, { frames, stall: true }]].map((views) => ({ views })))(
    'closes an incomplete run with $views',
    async ({ views }) => {
      const { close } = preview(views);
      await expect(recordFrameProfile(browser, 'url', { fixture, frames })).rejects.toThrow(/incomplete/);
      expect(close).toHaveBeenCalledOnce();
    }
  );
});
