export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error';

export interface LogAdapter {
  trace(message: string, ...args: unknown[]): void;
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

let adapter: LogAdapter | null = null;

export function setLogAdapter(newAdapter: LogAdapter | null): void {
  adapter = newAdapter;
}

export type LogListener = (level: LogLevel, message: string, details: readonly unknown[]) => void;

/** Written only by `listenToLog` and the stop it returns. */
const listeners = new Set<LogListener>();

/**
 * Hands `listener` each line from now on, whatever the adapter, until the returned stop.
 * @canonical Hear every line the logger logs
 */
export function listenToLog(listener: LogListener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function log(level: LogLevel, message: string, details: unknown[]): void {
  for (const listener of listeners) listener(level, message, details);
  adapter?.[level](message, ...details);
}

export function trace(message: string, ...args: unknown[]): void {
  log('trace', message, args);
}

export function debug(message: string, ...args: unknown[]): void {
  log('debug', message, args);
}

export function info(message: string, ...args: unknown[]): void {
  log('info', message, args);
}

export function warn(message: string, ...args: unknown[]): void {
  log('warn', message, args);
}

export function error(message: string, ...args: unknown[]): void {
  log('error', message, args);
}

/**
 * The message of a thrown value, which need not be an Error.
 * @canonical The message of a caught value
 */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * A write to the editor camera that the view ended under, or its stage refused, warns: no caller awaits it.
 * @canonical A UI write to the editor camera that no caller awaits
 */
export function warnOfCameraFailure(error: unknown): void {
  warn(`[EditorCamera] ${messageOf(error)}`);
}
