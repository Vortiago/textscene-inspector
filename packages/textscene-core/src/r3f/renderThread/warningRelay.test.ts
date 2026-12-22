import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLogAdapter, warn, type LogAdapter } from '@textscene/utils/logger';
import { channelPair } from './portChannel.testkit';
import { printWorkerWarnings, sendWarningsToPage, type WarningProtocol } from './warningRelay';

afterEach(() => setLogAdapter(null));

/** The adapter a host installs on its page. */
function hostAdapter() {
  const adapter = { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  setLogAdapter(adapter satisfies LogAdapter);
  return adapter;
}

describe('sendWarningsToPage', () => {
  it('sends a warning of the worker to the page', async () => {
    const { page, worker } = channelPair<WarningProtocol>();
    const received = new Promise((resolve) => page.on('warning', resolve));
    sendWarningsToPage(worker);

    warn('[Shadow] no atlas');

    expect(await received).toEqual(['[Shadow] no atlas']);
  });

  it('sends a caught value as its text, a value no message can clone included (edge case)', async () => {
    const { page, worker } = channelPair<WarningProtocol>();
    const received = new Promise((resolve) => page.on('warning', resolve));
    sendWarningsToPage(worker);

    warn('[Sky] no environment', new Error('lost'), Symbol('context'));

    expect(await received).toEqual(['[Sky] no environment', 'Error: lost', 'Symbol(context)']);
  });

  it('sends nothing once stopped', () => {
    const { worker } = channelPair<WarningProtocol>();
    const send = vi.spyOn(worker, 'send');

    sendWarningsToPage(worker)();
    warn('[Shadow] no atlas');

    expect(send).not.toHaveBeenCalled();
  });
});

describe('printWorkerWarnings', () => {
  it("prints a warning of the worker through the page's log adapter", async () => {
    const { page, worker } = channelPair<WarningProtocol>();
    const adapter = hostAdapter();
    printWorkerWarnings(page);

    worker.send('warning', ['[Sky] no environment', 'Error: lost']);

    await vi.waitFor(() =>
      expect(adapter.warn).toHaveBeenCalledExactlyOnceWith('[Sky] no environment', 'Error: lost')
    );
  });
});
