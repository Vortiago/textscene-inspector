import { beforeEach, describe, expect, it, vi } from 'vitest';
import { shootCanvas } from '../e2e/openFixture.mjs';
import { openTimedFixture } from '../e2e/performanceRunScenario.mjs';
import { resourceOptions, resourceReport } from './resources.mjs';

vi.mock('../e2e/openFixture.mjs', () => ({ shootCanvas: vi.fn() }));
vi.mock('../e2e/performanceRunScenario.mjs', () => ({ openTimedFixture: vi.fn() }));

describe('resourceOptions', () => {
  it('keeps one nested fixture and the two optional output paths', () => {
    expect(resourceOptions(['dir/a.tscn', '--out', 'report.json', '--panel', 'p.png'])).toEqual({
      fixture: 'dir/a.tscn',
      out: 'report.json',
      panel: 'p.png',
    });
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
const resources = { targetBytes: 4, targets: [], programBuilds: [] };
const diagnostics = { consoleErrors: [], pageErrors: [], failedRequests: [] };

function preview() {
  const context = { close: vi.fn() };
  const summary = { waitFor: vi.fn(), click: vi.fn() };
  const overlay = { locator: () => summary, getByText: () => ({ waitFor: vi.fn() }) };
  const page = {
    evaluate: (read) => read(),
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

    expect(shootCanvas).toHaveBeenCalledWith(page, fixture);
    expect(report).toEqual({ browser: 'test', fixture, views: [view, view] });
    expect(summary.click).not.toHaveBeenCalled();
    expect(context.close).toHaveBeenCalledOnce();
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
