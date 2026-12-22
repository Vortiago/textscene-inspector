import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { setLogAdapter, type LogAdapter, type LogLevel } from '@textscene/utils/logger';
import { channelPair } from './portChannel.testkit';
import { logWorkerLines, LINE_KEYS_KEPT, pageLogAdapter, type LogRelayProtocol } from './logRelay.js';

const delivered = () => new Promise((resolve) => setTimeout(resolve, 10));

/** The page's logger, which records each line, and a worker's relayed to it. */
function relayed() {
  const page: LogAdapter = { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  setLogAdapter(page);
  return { page, ...workerRelayed() };
}

/** The adapter a worker's logger takes, its channel to the page, and the stop of its relay. */
function workerRelayed() {
  const channel = channelPair<LogRelayProtocol>();
  const stop = logWorkerLines(channel.page);
  stops.push(stop);
  return { worker: pageLogAdapter(channel.worker), channel, stop };
}

const failedWith = (stack: string) => Object.assign(new Error('no context'), { stack });

const stops: (() => void)[] = [];
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  setLogAdapter(null);
});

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

  it("logs no copy of a line the page logged, as the worker's scene runs the page's scene code again", async () => {
    const { page, worker } = relayed();
    logger.warn('[Parser] Orphaned node');

    worker.warn('[Parser] Orphaned node');
    await delivered();

    expect(page.warn).toHaveBeenCalledOnce();
  });

  it('logs each copy past the lines of that text the page logged', async () => {
    const { page, worker } = relayed();
    logger.warn('[Parser] Orphaned node');

    worker.warn('[Parser] Orphaned node');
    worker.warn('[Parser] Orphaned node');
    await delivered();

    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it('logs each line the worker logs twice, when the page logged none of that text', async () => {
    const { page, worker } = relayed();

    worker.warn('[material] a line');
    worker.warn('[material] a line');
    await delivered();

    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it('logs a worker line whose detail differs from a page line of the same text', async () => {
    const { page, worker } = relayed();
    logger.error('[ErrorBoundary] render crashed:', new Error('a panel failed'));

    worker.error('[ErrorBoundary] render crashed:', new Error('the scene failed'));
    await delivered();

    expect(page.error).toHaveBeenCalledTimes(2);
  });

  it('logs no copy of a page line whose Error has another stack, as each bundle has its own', async () => {
    const { page, worker } = relayed();
    logger.error('[View] the view failed to mount', failedWith('Error: no context\n    at page.js:1:1'));

    worker.error('[View] the view failed to mount', failedWith('Error: no context\n    at worker.js:1:1'));
    await delivered();

    expect(page.error).toHaveBeenCalledOnce();
  });

  it("logs a line of each worker of the page, though another worker's line of that text came first", async () => {
    const { page, worker } = relayed();
    const other = workerRelayed();

    worker.warn('[material] a line');
    await delivered();
    other.worker.warn('[material] a line');
    await delivered();

    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it("lets one worker take a page line, so that another worker's line of that text is logged", async () => {
    const { page, worker } = relayed();
    const other = workerRelayed();
    logger.warn('[Parser] Orphaned node');

    worker.warn('[Parser] Orphaned node');
    await delivered();
    other.worker.warn('[Parser] Orphaned node');
    await delivered();

    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it("keeps the page's lines while another relay runs (edge case)", async () => {
    const { page, worker } = relayed();
    workerRelayed().stop();
    logger.warn('[Parser] Orphaned node');

    worker.warn('[Parser] Orphaned node');
    await delivered();

    expect(page.warn).toHaveBeenCalledOnce();
  });

  it("keeps the page's lines for a later relay when a stop is called twice (edge case)", async () => {
    const { page, stop } = relayed();
    stop();
    stop();
    const { worker } = workerRelayed();
    logger.warn('[Parser] Orphaned node');

    worker.warn('[Parser] Orphaned node');
    await delivered();

    expect(page.warn).toHaveBeenCalledOnce();
  });

  it("logs the next worker line of a text whose page copy came after the worker's line", async () => {
    const { page, worker } = relayed();
    worker.warn('[Parser] Orphaned node');
    await delivered();
    logger.warn('[Parser] Orphaned node');

    worker.warn('[Parser] Orphaned node');
    await delivered();

    expect(page.warn).toHaveBeenCalledTimes(3);
  });

  it('logs a worker line the page logged at another level', async () => {
    const { page, worker } = relayed();
    logger.info('[Parser] Orphaned node');

    worker.warn('[Parser] Orphaned node');
    await delivered();

    expect(page.warn).toHaveBeenCalledOnce();
  });

  it('forgets the oldest line the page logged past the lines it keeps (edge case)', async () => {
    const { page, worker } = relayed();
    logger.warn('[Parser] Orphaned node');
    for (let line = 0; line < LINE_KEYS_KEPT; line++) logger.info(`[Panel] line ${line}`);

    worker.warn('[Parser] Orphaned node');
    await delivered();

    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it('keeps a line the page logged again past the lines it logged since the first (edge case)', async () => {
    const { page, worker } = relayed();
    logger.warn('[Parser] Orphaned node');
    for (let line = 1; line < LINE_KEYS_KEPT; line++) logger.info(`[Panel] line ${line}`);
    logger.warn('[Parser] Orphaned node');
    logger.info('[Panel] one line more');

    worker.warn('[Parser] Orphaned node');
    await delivered();

    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it('logs nothing the worker sends after its stop (edge case)', async () => {
    const { page, worker, stop } = relayed();
    stop();

    worker.warn('[material] a line');
    await delivered();

    expect(page.warn).not.toHaveBeenCalled();
  });
});
