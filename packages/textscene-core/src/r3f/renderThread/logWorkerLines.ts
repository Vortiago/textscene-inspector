import * as logger from '@textscene/utils/logger';
import type { LogLevel } from '@textscene/utils/logger';
import { lineKey, type LoggedLine, type LogRelayProtocol } from './logRelay.js';
import type { PageChannel } from './portChannel.js';

/** A line that the other side never copies, such as a panel's, would otherwise stay for the page's life. */
export const LINE_KEYS_KEPT = 256;

/** By key, how many more lines the page logged than its workers did, since the page loaded. */
const tallies = new Map<string, number>();
/** Written only by `logWorkerLine`, around the line it logs, so that the page keeps no worker line. */
let isRelaying = false;

// From the page's load: the page parses a scene before it mounts the view whose worker parses it again.
logger.listenToLog(keepPageLine);

/** Logs each worker line with the page's logger, but a copy of a page line, until the channel closes. */
export function logWorkerLines(channel: PageChannel<LogRelayProtocol>): void {
  channel.on('log', logWorkerLine);
}

function keepPageLine(level: LogLevel, message: string, details: readonly unknown[]): void {
  if (!isRelaying) tally(lineKey(level, message, details), 1);
}

function logWorkerLine({ level, message, details, key }: LoggedLine): void {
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
