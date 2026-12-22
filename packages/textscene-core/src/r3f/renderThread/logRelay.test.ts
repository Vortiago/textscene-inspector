import { describe, expect, it, vi } from 'vitest';
import type { LogLevel } from '@textscene/utils/logger';
import { aTurn, delivered, pageOf } from './logRelay.testkit';
import { lineKey } from './logRelay.js';

/** The page's logger, which records each line, and a worker relayed to it, each module fresh. */
async function relayed() {
  vi.resetModules();
  const logger = await import('@textscene/utils/logger');
  const { logWorkerLines } = await import('./logWorkerLines.js');
  const { pageLogAdapter } = await import('./logRelay.js');
  const { page, relayWorker } = pageOf({ logger, logWorkerLines, pageLogAdapter });
  return { page, ...relayWorker() };
}

const failedAt = (stack: string) => Object.assign(new Error('no context'), { stack });

describe('lineKey', () => {
  it('keys a line apart from a line with another detail', () => {
    expect(lineKey('warn', '[material] a line', [16])).not.toBe(lineKey('warn', '[material] a line', [32]));
  });

  it('keys a line apart from a line with another text', () => {
    expect(lineKey('warn', '[material] a line', [])).not.toBe(lineKey('warn', '[material] another line', []));
  });

  it('keys an Error by its name and message, as its stack differs between bundles', () => {
    expect(lineKey('error', '[View] failed', [failedAt('at page.js:1:1')])).toBe(
      lineKey('error', '[View] failed', [failedAt('at worker.js:1:1')])
    );
  });

  it('keys a line apart from a line of another level (edge case)', () => {
    expect(lineKey('info', '[material] a line', [])).not.toBe(lineKey('warn', '[material] a line', []));
  });
});

describe('the log relay', () => {
  it.each<LogLevel>(['trace', 'debug', 'info', 'warn', 'error'])(
    "logs a %s line of the worker at its level with the page's logger",
    async (level) => {
      const { page, worker } = await relayed();

      worker[level]('[material] a line', 'a detail');
      await delivered(worker, page);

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
    const { page, worker } = await relayed();
    const refused = Object.assign(new Error('refused'), { stack });

    worker.warn('[material] a line', refused);
    await delivered(worker, page);

    expect(page.warn).toHaveBeenCalledWith('[material] a line', sent);
  });

  it('sends an array or a plain object as JSON, as a clone refuses one that holds a function', async () => {
    const { page, worker } = await relayed();

    worker.warn('[material] a line', [1, 'two'], { units: 16, run: () => {} });
    await delivered(worker, page);

    expect(page.warn).toHaveBeenCalledWith('[material] a line', '[1,"two"]', '{"units":16}');
  });

  it('sends a value that JSON or String refuses as its type, so the line still reaches the page (edge case)', async () => {
    const { page, worker } = await relayed();
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    const refusesText = new (class {
      toString(): string {
        throw new Error('no text');
      }
    })();

    worker.warn('[material] a line', cycle, refusesText);
    await delivered(worker, page);

    expect(page.warn).toHaveBeenCalledWith('[material] a line', '[object Object]', '[object Object]');
  });

  it('drops a line the worker logs after its channel closes (edge case)', async () => {
    const { page, worker, channel } = await relayed();
    channel.worker.close();

    worker.warn('[material] a line');
    await aTurn();

    expect(page.warn).not.toHaveBeenCalled();
  });
});
