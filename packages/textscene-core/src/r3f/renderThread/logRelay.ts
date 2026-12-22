import * as logger from '@textscene/utils/logger';
import type { LogAdapter, LogLevel } from '@textscene/utils/logger';
import type { PageChannel, WorkerChannel } from './portChannel.js';

/** A line the worker logged, with each detail as text, and the key that a page line it copies shares. */
export interface LoggedLine {
  readonly level: LogLevel;
  readonly message: string;
  readonly details: readonly string[];
  readonly key: string;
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
      channel.send('log', {
        level,
        message,
        details: details.map(detailText),
        key: lineKey(level, message, details),
      });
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
  if (detail instanceof Error) return errorText(detail);
  try {
    return isPlainData(detail) ? JSON.stringify(detail) : String(detail);
  } catch {
    // A cycle, or a `toString` that throws: the line still reaches the page.
    return Object.prototype.toString.call(detail);
  }
}

// Firefox and Safari leave the name and the message out of `stack`, which Chrome starts with.
function errorText(error: Error): string {
  const heading = errorHeading(error);
  const { stack } = error;
  if (stack === undefined) return heading;
  return stack.startsWith(heading) ? stack : `${heading}\n${stack}`;
}

const errorHeading = ({ name, message }: Error): string => (message ? `${name}: ${message}` : name);

/** An array or a plain object, which JSON writes as data. A node of three or other class instance is not. */
function isPlainData(detail: unknown): boolean {
  if (Array.isArray(detail)) return true;
  if (typeof detail !== 'object' || detail === null) return false;
  const prototype: unknown = Object.getPrototypeOf(detail);
  return prototype === Object.prototype || prototype === null;
}

/** A line that the other side never copies, such as a panel's, would otherwise stay for the page's life. */
export const LINE_KEYS_KEPT = 256;

/** By key, how many more lines the page logged than workers did, for every relay, until the last stop. */
const tallies = new Map<string, number>();
/** Written only by `logWorkerLines` and its stops: the page's lines are kept while a relay runs. */
let relays = 0;
let stopKeeping = (): void => {};
/** Written only by `relay`, around the line it logs, so that no relay keeps that line as a page line. */
let isRelaying = false;

/** Logs each worker line with the page's logger, but a copy of a page line, until the returned stop. */
export function logWorkerLines(channel: PageChannel<LogRelayProtocol>): () => void {
  if (relays++ === 0) stopKeeping = logger.listenToLog(keepPageLine);
  const stopRelaying = channel.on('log', relay);
  let isStopped = false;
  return () => {
    if (isStopped) return;
    isStopped = true;
    stopRelaying();
    if (--relays > 0) return;
    stopKeeping();
    tallies.clear();
  };
}

function keepPageLine(level: LogLevel, message: string, details: readonly unknown[]): void {
  if (!isRelaying) tally(lineKey(level, message, details), 1);
}

function relay({ level, message, details, key }: LoggedLine): void {
  // A copy: the worker's scene runs the page's scene code on the same commands.
  if (tally(key, -1) > 0) return;
  isRelaying = true;
  try {
    logger[level](message, ...details);
  } finally {
    isRelaying = false;
  }
}

// A page line also matches a worker line before it: the page's scene may parse after the worker's.
function tally(key: string, change: 1 | -1): number {
  const before = tallies.get(key) ?? 0;
  // Deleted first, as a Map keeps a key at its first place: the key forgotten is the one met longest ago.
  tallies.delete(key);
  if (before + change !== 0) tallies.set(key, before + change);
  if (tallies.size > LINE_KEYS_KEPT) tallies.delete(tallies.keys().next().value!);
  return before;
}

// Each Error by its name and message alone: its stack differs between the page's bundle and the worker's.
function lineKey(level: LogLevel, message: string, details: readonly unknown[]): string {
  const detailKeys = details.map((detail) =>
    detail instanceof Error ? errorHeading(detail) : detailText(detail)
  );
  return JSON.stringify([level, message, ...detailKeys]);
}
