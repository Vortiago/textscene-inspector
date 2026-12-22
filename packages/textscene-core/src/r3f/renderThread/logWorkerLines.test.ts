import { describe, expect, it, vi } from 'vitest';
import { delivered, pageOf } from './logRelay.testkit';

/** A page with fresh modules, whose logger records each line. */
async function freshPage() {
  vi.resetModules();
  const logger = await import('@textscene/utils/logger');
  const { LINE_KEYS_KEPT, logWorkerLines } = await import('./logWorkerLines.js');
  const { pageLogAdapter } = await import('./logRelay.js');
  return { LINE_KEYS_KEPT, ...pageOf({ logger, logWorkerLines, pageLogAdapter }) };
}

/** The page's logger, which records each line, and a worker relayed to it. */
async function relayed() {
  const page = await freshPage();
  return { ...page, ...page.relayWorker() };
}

const failedWith = (stack: string) => Object.assign(new Error('no context'), { stack });

describe('logWorkerLines', () => {
  it("logs no copy of a line the page logged, as the worker's scene runs the page's scene code again", async () => {
    const { page, worker, logger } = await relayed();
    logger.warn('[Parser] Orphaned node');

    worker.warn('[Parser] Orphaned node');
    await delivered(worker, page);

    expect(page.warn).toHaveBeenCalledOnce();
  });

  it('logs no copy of a line the page logged before the relay started', async () => {
    const { page, logger, relayWorker } = await freshPage();
    logger.warn('[Parser] Orphaned node');
    const { worker } = relayWorker();

    worker.warn('[Parser] Orphaned node');
    await delivered(worker, page);

    expect(page.warn).toHaveBeenCalledOnce();
  });

  it('logs each copy past the lines of that text the page logged', async () => {
    const { page, worker, logger } = await relayed();
    logger.warn('[Parser] Orphaned node');

    worker.warn('[Parser] Orphaned node');
    worker.warn('[Parser] Orphaned node');
    await delivered(worker, page);

    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it('logs each worker line of a text the page never logged', async () => {
    const { page, worker } = await relayed();

    worker.warn('[material] a line');
    worker.warn('[material] a line');
    await delivered(worker, page);

    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it('logs a worker line whose detail differs from a page line of the same text', async () => {
    const { page, worker, logger } = await relayed();
    logger.error('[ErrorBoundary] render crashed:', new Error('a panel failed'));

    worker.error('[ErrorBoundary] render crashed:', new Error('the scene failed'));
    await delivered(worker, page);

    expect(page.error).toHaveBeenCalledTimes(2);
  });

  it('logs no copy of a page line whose Error has another stack, as each bundle has its own', async () => {
    const { page, worker, logger } = await relayed();
    logger.error('[View] the view failed to mount', failedWith('Error: no context\n    at page.js:1:1'));

    worker.error('[View] the view failed to mount', failedWith('Error: no context\n    at worker.js:1:1'));
    await delivered(worker, page);

    expect(page.error).toHaveBeenCalledOnce();
  });

  it("logs a line of each worker of the page, though another worker's line of that text came first", async () => {
    const { page, worker, relayWorker } = await relayed();
    const other = relayWorker();

    worker.warn('[material] a line');
    await delivered(worker, page);
    other.worker.warn('[material] a line');
    await delivered(other.worker, page);

    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it("lets one worker take a page line, so that another worker's line of that text is logged", async () => {
    const { page, worker, logger, relayWorker } = await relayed();
    const other = relayWorker();
    logger.warn('[Parser] Orphaned node');

    worker.warn('[Parser] Orphaned node');
    await delivered(worker, page);
    other.worker.warn('[Parser] Orphaned node');
    await delivered(other.worker, page);

    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it("logs no copy of a worker line that the page logs after it, as the page's scene may parse last", async () => {
    const { page, worker, logger } = await relayed();
    worker.warn('[Parser] Orphaned node');
    await delivered(worker, page);

    logger.warn('[Parser] Orphaned node');

    expect(page.warn).toHaveBeenCalledOnce();
  });

  it("logs the next worker line of a text whose page copy came after the worker's line", async () => {
    const { page, worker, logger } = await relayed();
    worker.warn('[Parser] Orphaned node');
    await delivered(worker, page);
    logger.warn('[Parser] Orphaned node');

    worker.warn('[Parser] Orphaned node');
    await delivered(worker, page);

    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it('logs a worker line the page logged at another level', async () => {
    const { page, worker, logger } = await relayed();
    logger.info('[Parser] Orphaned node');

    worker.warn('[Parser] Orphaned node');
    await delivered(worker, page);

    expect(page.warn).toHaveBeenCalledOnce();
  });

  it('forgets the oldest line the page logged past the lines it keeps (edge case)', async () => {
    const { page, worker, logger, LINE_KEYS_KEPT } = await relayed();
    logger.warn('[Parser] Orphaned node');
    for (let line = 0; line < LINE_KEYS_KEPT; line++) logger.info(`[Panel] line ${line}`);

    worker.warn('[Parser] Orphaned node');
    await delivered(worker, page);

    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it('forgets the oldest line a worker logged past the lines it keeps (edge case)', async () => {
    const { page, worker, logger, LINE_KEYS_KEPT } = await relayed();
    worker.warn('[Parser] Orphaned node');
    for (let line = 0; line < LINE_KEYS_KEPT; line++) worker.info(`[TextureProcessor] Loaded: ${line}.png`);
    await delivered(worker, page);

    logger.warn('[Parser] Orphaned node');

    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it('logs again only the page lines past the lines it keeps, as the worker copies them (edge case)', async () => {
    const { page, worker, logger, LINE_KEYS_KEPT } = await relayed();
    const lines = Array.from({ length: LINE_KEYS_KEPT + 1 }, (_, line) => `[Parser] Orphaned node ${line}`);
    for (const line of lines) logger.warn(line);

    for (const line of lines) worker.warn(line);
    await delivered(worker, page);

    expect(page.warn).toHaveBeenCalledTimes(lines.length + 1);
  });

  it('keeps a line the page logged again past the lines it logged since the first (edge case)', async () => {
    const { page, worker, logger, LINE_KEYS_KEPT } = await relayed();
    logger.warn('[Parser] Orphaned node');
    for (let line = 1; line < LINE_KEYS_KEPT; line++) logger.info(`[Panel] line ${line}`);
    logger.warn('[Parser] Orphaned node');
    logger.info('[Panel] one line more');

    worker.warn('[Parser] Orphaned node');
    await delivered(worker, page);

    expect(page.warn).toHaveBeenCalledTimes(2);
  });
});
