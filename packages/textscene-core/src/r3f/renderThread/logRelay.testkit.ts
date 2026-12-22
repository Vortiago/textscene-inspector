import { vi } from 'vitest';
import type * as Logger from '@textscene/utils/logger';
import type { LogAdapter } from '@textscene/utils/logger';
import { channelPair } from './portChannel.testkit';
import type { LogRelayProtocol, pageLogAdapter } from './logRelay.js';
import type { logWorkerLines } from './logWorkerLines.js';
import type { PageChannel, WorkerChannel } from './portChannel.js';

/** Waits for the lines a worker sent to reach the page. */
export const delivered = () => new Promise((resolve) => setTimeout(resolve, 10));

/** The modules of one page, fresh for each test, as the page's tally of lines lasts for its life. */
export interface PageModules {
  readonly logger: typeof Logger;
  readonly logWorkerLines: typeof logWorkerLines;
  readonly pageLogAdapter: typeof pageLogAdapter;
}

/** A page whose logger records each line, and a way to relay a worker's lines to it. */
interface RelayPage {
  readonly logger: typeof Logger;
  readonly page: LogAdapter;
  /** The adapter of a worker whose lines the page logs from now on, and its channel. */
  readonly relayWorker: () => {
    worker: LogAdapter;
    channel: { page: PageChannel<LogRelayProtocol>; worker: WorkerChannel<LogRelayProtocol> };
  };
}

export function pageOf({ logger, logWorkerLines, pageLogAdapter }: PageModules): RelayPage {
  const page: LogAdapter = { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  logger.setLogAdapter(page);
  const relayWorker = () => {
    const channel = channelPair<LogRelayProtocol>();
    logWorkerLines(channel.page);
    return { worker: pageLogAdapter(channel.worker), channel };
  };
  return { logger, page, relayWorker };
}
