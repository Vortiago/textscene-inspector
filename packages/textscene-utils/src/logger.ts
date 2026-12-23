export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error';

export interface LogAdapter {
  trace(message: string, ...args: unknown[]): void;
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

let adapter: LogAdapter | null = null;
/** Written only by `withoutWarnings`, while its call runs. */
let areWarningsDropped = false;

export function setLogAdapter(newAdapter: LogAdapter | null): void {
  adapter = newAdapter;
}

/** Answers whether the adapter logs the line. */
export type LogFilter = (level: LogLevel, message: string, details: readonly unknown[]) => boolean;

/** Written only by `setLogFilter`. */
let filter: LogFilter | null = null;

/**
 * Hands `newFilter` each line from now on, whatever the adapter, and logs only the lines it passes.
 * @canonical Choose the lines the logger logs
 */
export function setLogFilter(newFilter: LogFilter | null): void {
  filter = newFilter;
}

function log(level: LogLevel, message: string, details: unknown[]): void {
  if (filter?.(level, message, details) === false) return;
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
  if (!areWarningsDropped) log('warn', message, args);
}

export function error(message: string, ...args: unknown[]): void {
  log('error', message, args);
}

/** @canonical Run a call and drop the warnings it logs */
export function withoutWarnings<T>(run: () => T): T {
  const wereDropped = areWarningsDropped;
  areWarningsDropped = true;
  try {
    return run();
  } finally {
    areWarningsDropped = wereDropped;
  }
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
