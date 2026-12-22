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

  it.each([
    [
      'a stack that names it, as Chrome writes one',
      'Error: refused\n    at draw (a.js:1:1)',
      'Error: refused\n    at draw (a.js:1:1)',
    ],
    [
      'a stack without its name and message, as Firefox and Safari write one',
      'draw@a.js:1:1',
      'Error: refused\ndraw@a.js:1:1',
    ],
    ['no stack (edge case)', undefined, 'Error: refused'],
  ])("sends an Error's name, message and stack for %s", async (_case, stack, sent) => {
    const { page, worker } = relayed();
    const refused = Object.assign(new Error('refused'), { stack });

    worker.warn('[material] a line', refused);
    await delivered();

    expect(page.warn).toHaveBeenCalledWith('[material] a line', sent);
  });

  it('sends an array or a plain object as JSON, as a clone refuses one that holds a function', async () => {
    const { page, worker } = relayed();

    worker.warn('[material] a line', [1, 'two'], { units: 16, run: () => {} });
    await delivered();

    expect(page.warn).toHaveBeenCalledWith('[material] a line', '[1,"two"]', '{"units":16}');
  });

  it('sends a value that JSON or String refuses as its type, so the line still reaches the page (edge case)', async () => {
    const { page, worker } = relayed();
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    const refusesText = new (class {
      toString(): string {
        throw new Error('no text');
      }
    })();

    worker.warn('[material] a line', cycle, refusesText);
    await delivered();

    expect(page.warn).toHaveBeenCalledWith('[material] a line', '[object Object]', '[object Object]');
  });

  it('drops a line the worker logs after its channel closes (edge case)', async () => {
    const { page, worker, channel } = relayed();
    channel.worker.close();

    worker.warn('[material] a line');
    await delivered();

    expect(page.warn).not.toHaveBeenCalled();
  });
});
