import type { ParsedImportFile } from '../../parser/importParser';
import { isGodotTextResourcePath } from '../../godot/project/resourceFormats';

export type LoadFailureCause = 'missing' | 'unparsed' | 'unimported';

export interface LoadFailure {
  readonly isFailed: true;
  /** The file, each text file through which it fails, and the file that failed first. */
  readonly chain: readonly string[];
  readonly cause: LoadFailureCause;
}

export type LoadOutcome = { readonly isFailed: false; readonly resourceType?: string | null } | LoadFailure;

/** The files whose failure fails a text file, or why it gave none. */
export type FailingReads = readonly string[] | UnparsedAfterReads | 'unparsed' | 'unread';

/** A file whose parse fails once each of `unparsedAfter` loads. */
export interface UnparsedAfterReads {
  readonly unparsedAfter: readonly string[];
}

export interface LoadFacts {
  readonly failingReads: (path: string) => Promise<FailingReads>;
  readonly exists: (path: string) => Promise<boolean>;
  readonly importFile: (
    path: string
  ) => Promise<Pick<ParsedImportFile, 'isValid' | 'resourceType' | 'importer'> | null>;
}

/** One file of a walk: why it fails on its own, or the files whose failure fails it, then its parse. */
type WalkedFile =
  | { readonly cause: LoadFailureCause }
  | {
      readonly reads: readonly string[];
      readonly failsToParse: boolean;
      readonly resourceType?: string | null;
    };

const LOADS: LoadOutcome = Object.freeze({ isFailed: false });

/** Rejects where a file that exists could not be read, so a read error of the host is no failure. */
export async function loadOutcome(path: string, facts: LoadFacts): Promise<LoadOutcome> {
  const walked = new Map<string, WalkedFile>();
  let level = [path];
  while (level.length > 0) {
    const files = await Promise.all(level.map((file) => walkedFile(file, facts)));
    files.forEach((file, index) => walked.set(level[index]!, file));
    level = [...new Set(files.flatMap((file) => ('reads' in file ? file.reads : [])))].filter(
      (read) => !walked.has(read)
    );
  }
  return outcomeIn(walked, path, new Map(), []);
}

async function walkedFile(path: string, facts: LoadFacts): Promise<WalkedFile> {
  if (!isGodotTextResourcePath(path)) return importedFile(path, facts);
  const reads = await facts.failingReads(path);
  if (typeof reads === 'object' && 'unparsedAfter' in reads)
    return { reads: reads.unparsedAfter, failsToParse: true };
  if (typeof reads !== 'string') return { reads, failsToParse: false };
  if (!(await facts.exists(path))) return { cause: 'missing' };
  if (reads === 'unparsed') return { cause: 'unparsed' };
  throw new Error(`read ${path}: the host lists the file but could not read it`);
}

async function importedFile(path: string, facts: LoadFacts): Promise<WalkedFile> {
  if (!(await facts.exists(path))) return { cause: 'missing' };
  const imported = await facts.importFile(path);
  if (imported?.isValid === false) return { cause: 'unimported' };
  // resource_importer_obj.cpp:694 and resource_importer_csv_translation.cpp:50-56
  const resourceType =
    imported?.importer === 'wavefront_obj'
      ? 'ArrayMesh'
      : imported?.importer === 'csv_translation'
        ? null
        : (imported?.resourceType ?? undefined);
  return { reads: [], failsToParse: false, resourceType };
}

// Godot refuses a cycle with its own error, which the previewer does not report, so a cycle reads as loads.
function outcomeIn(
  walked: ReadonlyMap<string, WalkedFile>,
  path: string,
  decided: Map<string, LoadOutcome>,
  stack: readonly string[]
): LoadOutcome {
  if (stack.includes(path)) return LOADS;
  const known = decided.get(path);
  if (known) return known;
  const file = walked.get(path)!;
  const outcome =
    'cause' in file ? failed(path, file.cause) : firstFailure(walked, path, file, decided, stack);
  decided.set(path, outcome);
  return outcome;
}

function firstFailure(
  walked: ReadonlyMap<string, WalkedFile>,
  path: string,
  file: Extract<WalkedFile, { reads: readonly string[] }>,
  decided: Map<string, LoadOutcome>,
  stack: readonly string[]
): LoadOutcome {
  for (const read of file.reads) {
    const outcome = outcomeIn(walked, read, decided, [...stack, path]);
    if (outcome.isFailed) return { ...outcome, chain: [path, ...outcome.chain] };
  }
  if (file.failsToParse) return failed(path, 'unparsed');
  return file.resourceType !== undefined ? { isFailed: false, resourceType: file.resourceType } : LOADS;
}

function failed(path: string, cause: LoadFailureCause): LoadFailure {
  return { isFailed: true, chain: [path], cause };
}
