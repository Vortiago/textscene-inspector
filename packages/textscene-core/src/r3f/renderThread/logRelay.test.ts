import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLogAdapter, type LogAdapter, type LogLevel } from '@textscene/utils/logger';
import { channelPair } from './portChannel.testkit';
import { logWorkerLines, pageLogAdapter, type LogRelayProtocol } from './logRelay.js';

const delivered = () => new Promise((resolve) => setTimeout(resolve, 10));

/** The page's logger, which records each line, and the adapter a worker's logger takes. */
function relayed() {
  const page: LogAdapter = { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  setLogAdapter(page);
  const channel = channelPair<LogRelayProtocol>();
  logWorkerLines(channel.page);
  return { page, worker: pageLogAdapter(channel.worker) };
}

afterEach(() => setLogAdapter(null));

describe('the log relay', () => {
  it.each<LogLevel>(['trace', 'debug', 'info', 'warn', 'error'])(
    "logs a %s line of the worker at its level with the page's logger",
    async (level) => {
      const { page, worker } = relayed();

      worker[level]('[material] a line', 'a detail');
      await delivered();

      expect(page[level]).toHaveBeenCalledWith('[material] a line', 'a detail');
    }
  );

  it('sends an Error as its message, and a value with a function as text, as neither need clone', async () => {
    const { page, worker } = relayed();

    worker.warn('[material] a line', new Error('refused'), { run: () => {} });
    await delivered();

    expect(page.warn).toHaveBeenCalledWith('[material] a line', 'refused', '[object Object]');
  });
});
