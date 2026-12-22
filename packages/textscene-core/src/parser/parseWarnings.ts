import { holdWarnings, warn, type Warning } from '@textscene/utils/logger';

/** What one parse warned of. `source` names the text: a scene source, or a heading laid on an instance. */
export interface ParseWarnings {
  source: string;
  warnings: readonly Warning[];
}

/** Each source's warnings as one text, by its last parse here. Written only by `printParseWarnings`. */
const parsedHere = new Map<string, string>();
/** Those printed for a worker, until this thread parses the source. Written only by the two prints. */
const printedForWorker = new Map<string, string>();

/** Where the warnings of a parse on this thread go. Written only by `sendParseWarnings`. */
let release: (parse: ParseWarnings) => void = printParseWarnings;

/**
 * Runs `parse`. A page and its render worker each parse the texts both hold, and warn once between them.
 *
 * @canonical The warnings of a scene text's parse, which the page and its render worker both run
 */
export function withParseWarnings<T>(source: string, parse: () => T): T {
  return holdWarnings(parse, (warnings) => release({ source, warnings }));
}

/** In a worker: hands each parse that warned to `send`, for the page to print. Returns the stop. */
export function sendParseWarnings(send: (parse: ParseWarnings) => void): () => void {
  release = (parse) => {
    if (parse.warnings.length > 0) send(parse);
  };
  return () => {
    release = printParseWarnings;
  };
}

export function printWorkerParseWarnings({ source, warnings }: ParseWarnings): void {
  const text = textOf(warnings);
  if (parsedHere.get(source) === text) return;
  printedForWorker.set(source, text);
  print(warnings);
}

function printParseWarnings({ source, warnings }: ParseWarnings): void {
  const printed = printedForWorker.get(source);
  printedForWorker.delete(source);
  parsedHere.delete(source);
  if (warnings.length === 0) return;
  const text = textOf(warnings);
  parsedHere.set(source, text);
  if (text !== printed) print(warnings);
}

/** The arguments as texts, as a worker's cross to the page. */
function textOf(warnings: readonly Warning[]): string {
  return JSON.stringify(warnings.map((warning) => warning.map(String)));
}

function print(warnings: readonly Warning[]): void {
  for (const warning of warnings) warn(...warning);
}
