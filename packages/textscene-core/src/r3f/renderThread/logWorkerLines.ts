import * as logger from '@textscene/utils/logger';
import type { LogLevel } from '@textscene/utils/logger';
import { lineKey, type LoggedLine, type LogRelayProtocol } from './logRelay.js';
import type { PageChannel } from './portChannel.js';

/** A line that the other side never copies, such as a panel's, would otherwise stay for the page's life. */
export const LINE_KEYS_KEPT = 256;

// Written only by `passPageLine` and `logWorkerLine`: a map for each side, so neither pushes out the other.
/** By key, the page lines that no worker line has copied yet, since the page loaded. */
const pageLinesAhead = new Map<string, number>();
/** By key, the worker lines no page line has copied yet: the page's scene may parse after the worker's. */
const workerLinesAhead = new Map<string, number>();
/** Written only by `logWorkerLine`, around the line it logs, so that the page passes each worker line. */
let isRelaying = false;

// From the page's load: the page parses a scene before it mounts the view whose worker parses it again.
logger.setLogFilter(passPageLine);

/** Logs each worker line with the page's logger, but a copy of a page line, until the channel closes. */
export function logWorkerLines(channel: PageChannel<LogRelayProtocol>): void {
  channel.on('log', logWorkerLine);
}

/** Answers false for a page line that copies a worker line the page logged. */
function passPageLine(level: LogLevel, message: string, details: readonly unknown[]): boolean {
  if (isRelaying) return true;
  const key = lineKey(level, message, details);
  if (takeOne(workerLinesAhead, key)) return false;
  addOne(pageLinesAhead, key);
  return true;
}

function logWorkerLine({ level, message, details, key }: LoggedLine): void {
  // A copy: the worker's scene runs the page's scene code on the same commands.
  if (takeOne(pageLinesAhead, key)) return;
  addOne(workerLinesAhead, key);
  isRelaying = true;
  try {
    logger[level](message, ...details);
  } finally {
    isRelaying = false;
  }
}

/** Takes one line of `key` from `lines`, or answers false when it holds none. */
function takeOne(lines: Map<string, number>, key: string): boolean {
  const count = lines.get(key);
  if (count === undefined) return false;
  if (count === 1) lines.delete(key);
  else lines.set(key, count - 1);
  return true;
}

function addOne(lines: Map<string, number>, key: string): void {
  const count = lines.get(key) ?? 0;
  // Deleted first, as a Map keeps a key at its first place: the key forgotten is the one met longest ago.
  lines.delete(key);
  lines.set(key, count + 1);
  if (lines.size > LINE_KEYS_KEPT) lines.delete(lines.keys().next().value!);
}
