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
  if (detail instanceof Error) return errorText(detail);
  try {
    return isPlainData(detail) ? JSON.stringify(detail) : String(detail);
  } catch {
    // A cycle, or a `toString` that throws: the line still reaches the page.
    return Object.prototype.toString.call(detail);
  }
}

// Firefox and Safari leave the name and the message out of `stack`, which Chrome starts with.
function errorText({ name, message, stack }: Error): string {
  const heading = message ? `${name}: ${message}` : name;
  if (stack === undefined) return heading;
  return stack.startsWith(heading) ? stack : `${heading}\n${stack}`;
}

/** An array or a plain object, which JSON writes as data. A node of three or other class instance is not. */
function isPlainData(detail: unknown): boolean {
  if (Array.isArray(detail)) return true;
  if (typeof detail !== 'object' || detail === null) return false;
  const prototype: unknown = Object.getPrototypeOf(detail);
  return prototype === Object.prototype || prototype === null;
}

/** A page line that no worker line copies, such as a panel's, would otherwise stay for the view's life. */
export const PAGE_LINES_KEPT = 256;

/** Logs each worker line with the page's logger, but a copy of a page line, until the returned stop. */
export function logWorkerLines(channel: PageChannel<LogRelayProtocol>): () => void {
  const pageLines = new Map<string, number>();
  let isRelaying = false;
  const stopListening = logger.listenToLog((level, message) => {
    if (!isRelaying) keepLine(pageLines, lineKey(level, message));
  });
  const stopRelaying = channel.on('log', ({ level, message, details }) => {
    // A copy: the worker's scene runs the page's scene code on the same commands.
    if (takeLine(pageLines, lineKey(level, message))) return;
    isRelaying = true;
    try {
      logger[level](message, ...details);
    } finally {
      isRelaying = false;
    }
  });
  return () => {
    stopListening();
    stopRelaying();
  };
}

// The level and the text alone: an Error's stack differs between the page's bundle and the worker's.
const lineKey = (level: LogLevel, message: string): string => `${level} ${message}`;

function keepLine(pageLines: Map<string, number>, key: string): void {
  const count = pageLines.get(key) ?? 0;
  // Deleted first, as a Map keeps a key at its first place: the line forgotten is the one logged longest ago.
  pageLines.delete(key);
  pageLines.set(key, count + 1);
  if (pageLines.size > PAGE_LINES_KEPT) pageLines.delete(pageLines.keys().next().value!);
}

/** Whether `pageLines` held a line of `key`, which this takes. */
function takeLine(pageLines: Map<string, number>, key: string): boolean {
  const count = pageLines.get(key);
  if (count === undefined) return false;
  if (count === 1) pageLines.delete(key);
  else pageLines.set(key, count - 1);
  return true;
}
