import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sceneStillLoading } from '../visual/previewServer.mjs';
import { openTimedFixture } from '../e2e/performanceRunScenario.mjs';
import { resourceOptions, resourceReport } from './resources.mjs';

vi.mock('../visual/previewServer.mjs', async (original) => ({
  ...(await original()),
  sceneStillLoading: vi.fn(),
}));
vi.mock('../e2e/performanceRunScenario.mjs', async (original) => ({
  ...(await original()),
  openTimedFixture: vi.fn(),
}));

describe('resourceOptions', () => {
  it('keeps one nested fixture and the two optional output paths', () => {
    expect(resourceOptions(['dir/a.tscn', '--out', 'report.json', '--panel', 'p.png'])).toEqual({
      fixture: 'dir/a.tscn',
      out: 'report.json',
      panel: 'p.png',
    });
  });

  it('rejects an unknown render thread', () => {
    expect(() => resourceOptions(['a.tscn', '--render-thread', 'unknown'])).toThrow(
      'expected --render-thread page'
    );
  });

  it.each([
    [],
    ['a.tscn', 'b.tscn'],
    ['a.tscn', '--out', ''],
    ['a.tscn', '--out', 'p.png', '--panel', './p.png'],
  ])('rejects a missing or extra fixture or unusable output paths (%s)', (...args) =>
    expect(() => resourceOptions(args)).toThrow()
  );
});

const browser = { version: () => 'test' };
const fixture = 'a.tscn';
const resources = { targetBytes: 4, targets: [], programBuilds: [], nodeBuilds: [] };
const diagnostics = { consoleErrors: [], pageErrors: [], failedRequests: [] };

function preview() {
  const context = { close: vi.fn() };
  const summary = { waitFor: vi.fn(), click: vi.fn() };
  const overlay = {
    locator: (selector, options) => {
      const headings = ['Submitted geometry per frame', 'Targets ~105.7 MiB · 15 shader builds'];
      const matches = headings.filter((text) => !options?.hasText || options.hasText.test(text));
      if (selector !== 'summary' || matches.length !== 1 || matches[0] !== headings[1])
        throw new Error('expected the render target summary alone');
      return summary;
    },
    getByText: () => ({ waitFor: vi.fn() }),
  };
  const page = {
    evaluate: (read, arg) => read(arg),
    getByTestId: () => overlay,
    screenshot: vi.fn(),
  };
  openTimedFixture.mockResolvedValue({ page, context, diagnostics });
  return { page, context, summary };
}

describe('resourceReport', () => {
  const profile = vi.fn();
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('textscene', { profile });
    return () => vi.unstubAllGlobals();
  });

  it('records resources per view without printing short-window frame timings', async () => {
    const { page, context, summary } = preview();
    const view = { resources, programs: 1, device: { gpu: 'test' } };
    profile.mockResolvedValue([
      { ...view, cpuMs: 3 },
      { ...view, cpuMs: 5 },
    ]);

    const report = await resourceReport(browser, 'url', { fixture });

    expect(sceneStillLoading).toHaveBeenCalledWith(page);
    expect(sceneStillLoading).toHaveBeenCalledBefore(profile);
    expect(profile).toHaveBeenCalledWith({ frames: 2 });
    expect(report).toEqual({ browser: 'test', fixture, views: [view, view] });
    expect(summary.click).not.toHaveBeenCalled();
    expect(context.close).toHaveBeenCalledOnce();
  });

  it('records the page thread in the report and opens the same thread in the preview', async () => {
    preview();
    profile.mockResolvedValue([{ resources }]);
    const options = resourceOptions([fixture, '--render-thread', 'page']);
    const report = await resourceReport(browser, 'url', options);
    expect(report.renderThread).toBe('page');
    expect(openTimedFixture).toHaveBeenCalledWith(
      browser,
      'url',
      expect.objectContaining({
        params: { renderThread: 'page' },
      })
    );
  });

  it('opens only the resource inventory for a panel screenshot when geometry is available', async () => {
    const { page, summary } = preview();
    profile.mockResolvedValue([{ resources }]);
    await resourceReport(browser, 'url', { fixture, panel: 'resources.png' });
    expect(summary.click).toHaveBeenCalledOnce();
    expect(summary.click).toHaveBeenCalledBefore(page.screenshot);
    expect(page.screenshot).toHaveBeenCalledWith({ path: 'resources.png' });
  });

  it('waits for load and texture statuses even while frame timings change', async () => {
    const { context } = preview();
    sceneStillLoading.mockResolvedValue('texture uploads pending');
    await expect(resourceReport(browser, 'url', { fixture })).rejects.toThrow('texture uploads pending');
    expect(profile).not.toHaveBeenCalled();
    expect(context.close).toHaveBeenCalledOnce();
  });

  it('stops waiting for a renderer that no longer delivers frames', async () => {
    vi.useFakeTimers();
    try {
      const { context } = preview();
      profile.mockReturnValue(new Promise(() => {}));
      const failed = expect(resourceReport(browser, 'url', { fixture })).rejects.toThrow('Timed out');
      await vi.advanceTimersByTimeAsync(90_000);
      await failed;
      expect(context.close).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the tables before taking an optional image', async () => {
    const { page, summary } = preview();
    profile.mockResolvedValue([{ resources }]);
    await resourceReport(browser, 'url', { fixture, panel: 'panel.png' });

    expect(summary.click).toHaveBeenCalledBefore(page.screenshot);
    expect(page.screenshot).toHaveBeenCalledWith({ path: 'panel.png' });
  });

  it('fails and closes the context when a view did not record resources', async () => {
    const { context } = preview();
    profile.mockResolvedValue([{}]);

    await expect(resourceReport(browser, 'url', { fixture })).rejects.toThrow('missing resource profile');
    expect(context.close).toHaveBeenCalledOnce();
  });
});
