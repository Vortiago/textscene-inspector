import { setLogAdapter, warn } from '@textscene/utils/logger';
import type { PageChannel, WorkerChannel } from './portChannel.js';

export interface WarningProtocol {
  page: { events: Record<never, never>; serves: Record<never, never> };
  worker: {
    /** A warning's message, then its other arguments as texts, since a caught value may not clone. */
    events: { warning: readonly [message: string, ...args: string[]] };
    serves: Record<never, never>;
  };
}

const ignore = (): void => {};

/** The host's log adapter is on the page, so a worker's own `warn` prints nowhere. Returns the stop. */
export function sendWarningsToPage(channel: WorkerChannel<WarningProtocol>): () => void {
  setLogAdapter({
    trace: ignore,
    debug: ignore,
    info: ignore,
    error: ignore,
    warn: (message, ...args) => channel.send('warning', [message, ...args.map(String)]),
  });
  return () => setLogAdapter(null);
}

export function printWorkerWarnings(channel: PageChannel<WarningProtocol>): void {
  channel.on('warning', (warning) => warn(...warning));
}
