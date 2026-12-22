import * as logger from '@textscene/utils/logger';
import type { LogAdapter, LogLevel } from '@textscene/utils/logger';
import type { PageChannel, WorkerChannel } from './portChannel.js';

/** A line the worker logged, with each detail as text. */
export interface LoggedLine {
  readonly level: LogLevel;
  readonly message: string;
  readonly details: readonly string[];
}

export interface LogRelayProtocol {
  page: { events: Record<never, never>; serves: Record<never, never> };
  worker: { events: { log: LoggedLine }; serves: Record<never, never> };
}

/** The worker's adapter: it sends each line to the page, which logs it with its own adapter. */
export function pageLogAdapter(channel: WorkerChannel<LogRelayProtocol>): LogAdapter {
  const relay =
    (level: LogLevel) =>
    (message: string, ...details: unknown[]): void =>
      channel.send('log', { level, message, details: details.map(detailText) });
  return {
    trace: relay('trace'),
    debug: relay('debug'),
    info: relay('info'),
    warn: relay('warn'),
    error: relay('error'),
  };
}

// Text, not the value: a value that holds a function or a node of three throws DataCloneError on the way.
function detailText(detail: unknown): string {
  return detail instanceof Error ? (detail.stack ?? detail.message) : String(detail);
}

/** Logs each line the worker sends with the page's logger. */
export function logWorkerLines(channel: PageChannel<LogRelayProtocol>): void {
  channel.on('log', ({ level, message, details }) => logger[level](message, ...details));
}
