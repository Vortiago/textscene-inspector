import { descendsFromClass } from '../../godot/classdb/classBaseTypes';
import type { Vector2 } from '../../godot/math/vector';
import { NATIVE_TEXTURE_HEADERS } from '../formats/image/nativeTextureHeader';
import { hasNativeTextureHeader } from '../formats/image/extensions';
import { fileExtension } from '../fileExtension';
import type { ParsedImportFile } from '../../parser/importParser';
import { isGodotTextResourcePath } from '../../godot/project/resourceFormats';

export type LoadFailureCause = 'missing' | 'unparsed' | 'unimported';

export interface LoadFailure {
  readonly isFailed: true;
  /** The file, each text file through which it fails, and the file that failed first. */
  readonly chain: readonly string[];
  readonly cause: LoadFailureCause;
}

interface LoadedFile {
  readonly isFailed: false;
  readonly resourceType?: string | null;
  readonly textureSize?: Vector2;
  readonly requiredHintBase?: string;
}

export type LoadOutcome = LoadedFile | LoadFailure;

/** The files whose failure fails a text file, or why it gave none. */
export type FailingReads = readonly ReadPath[] | UnparsedAfterReads | 'unparsed' | 'unread';

type ReadPath = string | { readonly path: string; readonly typeHint: string };

function pathOf(read: ReadPath): string {
  return typeof read === 'string' ? read : read.path;
}

/** A file whose parse fails once each of `unparsedAfter` loads. */
export interface UnparsedAfterReads {
  readonly unparsedAfter: readonly ReadPath[];
}

export interface LoadFacts {
  readonly failingReads: (path: string) => Promise<FailingReads>;
  readonly exists: (path: string) => Promise<boolean>;
  readonly readPrefix?: (path: string, maxBytes: number) => Promise<ArrayBuffer | null>;
  readonly importFile: (
    path: string
  ) => Promise<Pick<ParsedImportFile, 'isValid' | 'resourceType' | 'importer'> | null>;
}

/** One file of a walk: why it fails on its own, or the files whose failure fails it, then its parse. */
type WalkedFile =
  | { readonly cause: LoadFailureCause }
  | {
      readonly reads: readonly ReadPath[];
      readonly failsToParse: boolean;
      readonly loaded?: LoadedFile;
    };

const LOADS: LoadOutcome = Object.freeze({ isFailed: false });

/** Rejects where a file that exists could not be read, so a read error of the host is no failure. */
export async function loadOutcome(path: string, facts: LoadFacts): Promise<LoadOutcome> {
  const walked = new Map<string, WalkedFile>();
  let level = [path];
  while (level.length > 0) {
    const files = await Promise.all(level.map((file) => walkedFile(file, facts)));
    files.forEach((file, index) => walked.set(level[index]!, file));
    level = [...new Set(files.flatMap((file) => ('reads' in file ? file.reads.map(pathOf) : [])))].filter(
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
  const extension = fileExtension(path);
  if (!imported && hasNativeTextureHeader(extension) && facts.readPrefix) {
    const reader = NATIVE_TEXTURE_HEADERS[extension];
    const bytes = await facts.readPrefix(path, reader.bytes);
    if (!bytes) throw new Error(`read ${path}: the host could not provide the texture header`);
    const header = reader.read(bytes);
    return header
      ? {
          reads: [],
          failsToParse: false,
          loaded: { isFailed: false, ...header, requiredHintBase: reader.hintBase },
        }
      : { cause: 'unparsed' };
  }
  // resource_importer_obj.cpp:694 and resource_importer_csv_translation.cpp:50-56
  const resourceType =
    imported?.importer === 'wavefront_obj'
      ? 'ArrayMesh'
      : imported?.importer === 'csv_translation'
        ? null
        : (imported?.resourceType ?? undefined);
  const loaded = resourceType === undefined ? undefined : { isFailed: false as const, resourceType };
  return { reads: [], failsToParse: false, loaded };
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
  file: Extract<WalkedFile, { reads: readonly ReadPath[] }>,
  decided: Map<string, LoadOutcome>,
  stack: readonly string[]
): LoadOutcome {
  for (const read of file.reads) {
    const child = pathOf(read);
    const outcome = outcomeIn(walked, child, decided, [...stack, path]);
    if (outcome.isFailed) return { ...outcome, chain: [path, ...outcome.chain] };
    if (typeof read !== 'string' && refusesLoadHint(outcome, read.typeHint))
      return { isFailed: true, cause: 'unparsed', chain: [path, child] };
  }
  if (file.failsToParse) return failed(path, 'unparsed');
  return file.loaded ?? LOADS;
}

/** An empty type hint admits every loader (resource_loader.cpp:58-67, texture_loader_dds.cpp:732-734). */
export function refusesLoadHint(file: LoadedFile, hint: string | undefined): boolean {
  return Boolean(hint && file.requiredHintBase && !descendsFromClass(hint, file.requiredHintBase));
}

function failed(path: string, cause: LoadFailureCause): LoadFailure {
  return { isFailed: true, chain: [path], cause };
}
