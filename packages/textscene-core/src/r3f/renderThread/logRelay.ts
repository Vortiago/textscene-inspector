import type { LogAdapter, LogLevel } from '@textscene/utils/logger';
import type { WorkerChannel } from './portChannel.js';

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
  const sendAt =
    (level: LogLevel) =>
    (message: string, ...details: unknown[]): void => {
      const texts = details.map(detailText);
      channel.send('log', { level, message, details: texts, key: keyOf(level, message, details, texts) });
    };
  return {
    trace: sendAt('trace'),
    debug: sendAt('debug'),
    info: sendAt('info'),
    warn: sendAt('warn'),
    error: sendAt('error'),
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

/** The key that a line and each copy of it share. */
export const lineKey = (level: LogLevel, message: string, details: readonly unknown[]): string =>
  keyOf(level, message, details, details.map(detailText));

// Each Error by its name and message alone: its stack differs between the page's bundle and the worker's.
function keyOf(
  level: LogLevel,
  message: string,
  details: readonly unknown[],
  texts: readonly string[]
): string {
  const detailKeys = details.map((detail, index) =>
    detail instanceof Error ? errorHeading(detail) : texts[index]
  );
  return JSON.stringify([level, message, ...detailKeys]);
}
