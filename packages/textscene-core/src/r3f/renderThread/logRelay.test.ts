import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLogAdapter, type LogAdapter, type LogLevel } from '@textscene/utils/logger';
import { channelPair } from './portChannel.testkit';
import { logWorkerLines, pageLogAdapter, type LogRelayProtocol } from './logRelay.js';

const delivered = () => new Promise((resolve) => setTimeout(resolve, 10));

/** The page's logger, which records each line, the adapter a worker's logger takes, and their channel. */
function relayed() {
  const page: LogAdapter = { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  setLogAdapter(page);
  const channel = channelPair<LogRelayProtocol>();
  logWorkerLines(channel.page);
  return { page, worker: pageLogAdapter(channel.worker), channel };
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

  it('sends an Error as its stack, and a value with a function as text, as neither need clone', async () => {
    const { page, worker } = relayed();
    const refused = new Error('refused');

    worker.warn('[material] a line', refused, { run: () => {} });
    await delivered();

    expect(page.warn).toHaveBeenCalledWith('[material] a line', refused.stack, '[object Object]');
  });

  it('drops a line the worker logs after its channel closes (edge case)', async () => {
    const { page, worker, channel } = relayed();
    channel.worker.close();

    worker.warn('[material] a line');
    await delivered();

    expect(page.warn).not.toHaveBeenCalled();
  });
});
