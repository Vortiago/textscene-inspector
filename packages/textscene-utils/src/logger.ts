export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error';

export interface LogAdapter {
  trace(message: string, ...args: unknown[]): void;
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

export type Warning = readonly [message: string, ...args: unknown[]];

let adapter: LogAdapter | null = null;
/** The warnings of the innermost `holdWarnings` that runs now. Written only by it, and null outside one. */
let held: Warning[] | null = null;

export function setLogAdapter(newAdapter: LogAdapter | null): void {
  adapter = newAdapter;
}

export function trace(message: string, ...args: unknown[]): void {
  adapter?.trace(message, ...args);
}

export function debug(message: string, ...args: unknown[]): void {
  adapter?.debug(message, ...args);
}

export function info(message: string, ...args: unknown[]): void {
  adapter?.info(message, ...args);
}

export function warn(message: string, ...args: unknown[]): void {
  if (held) held.push([message, ...args]);
  else adapter?.warn(message, ...args);
}

export function error(message: string, ...args: unknown[]): void {
  adapter?.error(message, ...args);
}

/**
 * `release` gets the warnings of a `run` that throws too.
 * @canonical The warnings a call logs, held for the caller in place of a print
 */
export function holdWarnings<T>(run: () => T, release: (warnings: readonly Warning[]) => void): T {
  const outer = held;
  const warnings: Warning[] = [];
  held = warnings;
  try {
    return run();
  } finally {
    held = outer;
    release(warnings);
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
