import * as logger from '@textscene/utils/logger';
import type { LogLevel } from '@textscene/utils/logger';
import {
  printWorkerParseWarnings,
  sendParseWarnings,
  type ParseWarnings,
} from '../../parser/parseWarnings.js';
import type { PageChannel, WorkerChannel } from './portChannel.js';

/** One log call of the worker. Its arguments cross as texts, since a caught value may not clone. */
interface WorkerLogLine {
  level: LogLevel;
  message: string;
  args: string[];
}

export interface LogProtocol {
  page: { events: Record<never, never>; serves: Record<never, never> };
  worker: {
    events: {
      log: WorkerLogLine;
      /** Apart from the log, since the page may parse the same text and print the same warnings. */
      parseWarnings: ParseWarnings;
    };
    serves: Record<never, never>;
  };
}

/** The host's log adapter is on the page, so a worker's own log prints nowhere. Returns the stop. */
export function sendLogToPage(channel: WorkerChannel<LogProtocol>): () => void {
  const sendAt =
    (level: LogLevel) =>
    (message: string, ...args: unknown[]): void =>
      channel.send('log', { level, message, args: args.map(String) });
  logger.setLogAdapter({
    trace: sendAt('trace'),
    debug: sendAt('debug'),
    info: sendAt('info'),
    warn: sendAt('warn'),
    error: sendAt('error'),
  });
  const stopParseWarnings = sendParseWarnings(({ source, warnings }) =>
    channel.send('parseWarnings', {
      source,
      warnings: warnings.map(([message, ...args]) => [message, ...args.map(String)] as const),
    })
  );
  return () => {
    stopParseWarnings();
    logger.setLogAdapter(null);
  };
}

export function printWorkerLog(channel: PageChannel<LogProtocol>): void {
  channel.on('log', ({ level, message, args }) => logger[level](message, ...args));
  channel.on('parseWarnings', printWorkerParseWarnings);
}
