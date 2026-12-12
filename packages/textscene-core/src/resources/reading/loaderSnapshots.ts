/**
 * The host for code with no hooks: snapshots over the loader's caches, the first adapter of the
 * inner seam. A snapshot answers each file once, so a run sees one consistent view, and records
 * each file it asked for, a miss included: a parsed resource file, or the value of a processor.
 */

import type { ParsedResource } from '../../parser/parsedResource';
import {
  answeredOnce,
  cacheOwner,
  NOTHING_CACHED,
  recordingReads,
  type CacheSource,
} from '../../r3f/cacheSources';
import type { ResourceProcessor } from '../createResourceProcessor';
import { FILE_KIND_BUSES, LOAD_OUTCOMES, PARSED_RESOURCES, type FileKind } from '../fileKinds';
import type { LoadOutcome } from '../loadFailure/loadOutcome';
import type { CachedFile } from '../useLoadedFiles';
import type { ResourceLoader } from '../ResourceLoader';
import type { WorkCount } from '../workCount';
import type { ResourceSnapshot } from './read';
import { snapshotOver } from './snapshot';
import { subscribeToNothing } from '@textscene/utils/subscribeToNothing';

export interface SnapshotSource {
  /** The same snapshot until a read it recorded would answer differently. */
  current(): ResourceSnapshot;
  /**
   * Starts a new snapshot for a new reader, so the files it records are that reader's alone. A
   * file that reloads keeps its last answer across it.
   */
  restart(): void;
  /**
   * The parsed resource files as the current snapshot reads them, for a reader that walks a file's
   * text itself: each read is recorded, requested and reported with the snapshot's own.
   */
  parsedFiles(): CacheSource<ParsedResource>;
  /** Requests and pins each file the current snapshot read. Call it after commit, never in render. */
  request(): void;
  /** `onStale` hears a load, a failure or a reload of a file the current snapshot read. */
  subscribe(onStale: () => void, pending?: WorkCount | null): () => void;
  /** Null for an address the file does not declare, and for a file Godot fails to load. */
  files(): ReadonlyMap<string, CachedFile<object>>;
}

/** One kind of file the snapshots read: its cache, kept while a file reloads, and what the current snapshot read. */
interface KindReads {
  readonly cache: ResourceProcessor<object>;
  readonly settled: CacheSource<object>;
  /** Written only by the snapshot's recording. A new snapshot starts it empty. */
  reads: Map<string, CachedFile<object>>;
  /** Written only by `start`: what the snapshot before the current one read. */
  previousReads: ReadonlyMap<string, CachedFile<object>>;
  /** Written only by `request` and the last unsubscribe: the files this source holds pinned. */
  readonly pinned: Set<string>;
}

interface Reload {
  readonly kind: KindReads;
  readonly path: string;
  readonly owner: () => void;
  readonly finish: () => void;
}

const NO_PARSED_FILES: CacheSource<ParsedResource> = {
  owner: cacheOwner(NOTHING_CACHED),
  getCached: () => null,
};
const NO_LOADER_SNAPSHOT = snapshotOver(NO_PARSED_FILES);
const NO_FILES = new Map<string, never>();

/** The source with no loader: every file is missing, as `useResource` answers outside its provider. */
export const NO_LOADER: SnapshotSource = {
  current: () => NO_LOADER_SNAPSHOT,
  restart: () => {},
  parsedFiles: () => NO_PARSED_FILES,
  request: () => {},
  subscribe: subscribeToNothing,
  files: () => NO_FILES,
};

export function loaderSnapshots(loader: ResourceLoader): SnapshotSource {
  /** Written only by `kindReads`: each kind of file a snapshot of this source has read. */
  const kinds = new Map<FileKind<object>, KindReads>();
  const kindReads = (fileKind: FileKind<object>): KindReads => {
    let found = kinds.get(fileKind);
    if (!found) {
      const cache = fileKind.cacheOf(loader);
      found = {
        cache,
        settled: keptWhileReloading(cache),
        reads: new Map(),
        previousReads: new Map(),
        pinned: new Set(),
      };
      kinds.set(fileKind, found);
    }
    return found;
  };
  const parsed = kindReads(PARSED_RESOURCES);
  /** Written only by the snapshot's address listener. A new snapshot starts it empty. */
  let addresses = new Map<string, ParsedResource | null>();
  let listeners = 0;
  // A reload holds the old value on screen, so the snapshot alone cannot tell a view to wait.
  let reloads: Set<Reload> | undefined;
  const finishReloads = (done: (reload: Reload) => boolean) => {
    if (!reloads) return;
    for (const reload of reloads) {
      if (!done(reload)) continue;
      reloads.delete(reload);
      reload.finish();
    }
  };

  /** A new snapshot, with the recording reader of parsed files that reads as it does. */
  const start = () => {
    const requiredOutcomes = new Set<string>();
    kinds.forEach((kind) => {
      kind.previousReads = kind.reads;
      kind.reads = new Map();
    });
    addresses = new Map();
    const found = addresses;
    const recordedIn = (kind: KindReads) => {
      const recorded = kind.reads;
      return recordingReads(answeredOnce(kind.settled), (path, answer) => recorded.set(path, answer));
    };
    const parsedFiles = recordedIn(parsed) as CacheSource<ParsedResource>;
    /** Written only by `loaded`: the recording reader of each kind, for this snapshot. */
    const loadedFiles = new Map<FileKind<object>, CacheSource<object>>();
    const snapshot = snapshotOver({
      ...parsedFiles,
      loaded(fileKind, address, settlement) {
        let files = loadedFiles.get(fileKind);
        if (!files) loadedFiles.set(fileKind, (files = recordedIn(kindReads(fileKind))));
        const answer = files.getCached(address);
        if (fileKind !== LOAD_OUTCOMES) return answer;
        if (settlement !== 'required') return failureOf(answer);
        requiredOutcomes.add(address);
        return answer;
      },
      onAddress: (address, file) => found.set(address, file),
    });
    return { snapshot, parsedFiles, requiredOutcomes };
  };
  let current = start();
  const isStale = () => {
    for (const [fileKind, { reads, settled }] of kinds) {
      for (const [path, answer] of reads) {
        const next = settled.getCached(path);
        if (next === answer) continue;
        if (
          fileKind !== LOAD_OUTCOMES ||
          current.requiredOutcomes.has(path) ||
          failureOf(next) !== failureOf(answer)
        )
          return true;
      }
    }
    return false;
  };

  return {
    current() {
      if (isStale()) current = start();
      return current.snapshot;
    },
    restart() {
      current = start();
    },
    parsedFiles() {
      if (isStale()) current = start();
      return current.parsedFiles;
    },
    request() {
      kinds.forEach(requestReads);
      // A new reader can drop a file while its old request is still in flight.
      if (reloads?.size) finishReloads(({ kind, path }) => !kind.reads.has(path));
    },
    subscribe(onStale, pending) {
      listeners++;
      const unsubscribe = loader.eventBus.onChange(FILE_KIND_BUSES, ({ busType, event, key }) => {
        for (const [fileKind, kind] of kinds) {
          if (!fileKind.busTypes.includes(busType)) continue;
          if (event !== 'invalidated') {
            if (kind.reads.has(key)) onStale();
            if (reloads?.size) finishReloads((reload) => reload.kind === kind && reload.path === key);
          } else if (kind.reads.has(key)) {
            if (pending && kind.reads.get(key) !== undefined) {
              reloads ??= new Set();
              beginReload(reloads, kind, key, pending, unsubscribe);
            }
            kind.cache.request(key);
          }
        }
      });
      return () => {
        unsubscribe();
        if (reloads?.size) finishReloads(({ owner }) => owner === unsubscribe);
        if (--listeners > 0) return;
        kinds.forEach(({ cache, pinned }) => {
          pinned.forEach((path) => cache.unpin(path));
          pinned.clear();
        });
      };
    },
    files() {
      const files = new Map<string, CachedFile<object>>();
      kinds.forEach(({ reads }, fileKind) => {
        if (fileKind !== LOAD_OUTCOMES) reads.forEach((answer, path) => files.set(path, answer));
      });
      addresses.forEach((answer, address) => files.set(address, answer));
      // Last, so a file Godot fails to load reports missing whatever else read it.
      kinds.get(LOAD_OUTCOMES)?.reads.forEach((answer, path) => failureOf(answer) && files.set(path, null));
      return files;
    },
  };
}

/**
 * Requests and pins each file `kind` read, and unpins each that neither the current snapshot nor
 * the one before it read. A reader may read again on a new snapshot after this runs, so a file
 * leaves the pins one snapshot after its last read.
 */
function requestReads({ cache, reads, previousReads, pinned }: KindReads): void {
  for (const path of reads.keys()) {
    if (!pinned.has(path)) cache.pin(path);
    pinned.add(path);
    if (cache.getCached(path) === undefined && !cache.isLoading(path)) cache.request(path);
  }
  for (const path of pinned) {
    if (reads.has(path) || previousReads.has(path)) continue;
    cache.unpin(path);
    pinned.delete(path);
  }
}

/**
 * `cache`, answering a file that reloads with its last settled answer, as `useResource` keeps the
 * old value on screen while a key reloads.
 */
function keptWhileReloading<T extends object>(cache: ResourceProcessor<T>): CacheSource<T> {
  /** Written only by `getCached`: the last answer of each path that has settled. */
  const last = new Map<string, T | null>();
  return {
    owner: cacheOwner(cache),
    getCached(path) {
      const answer = cache.getCached(path);
      if (answer !== undefined) last.set(path, answer);
      return answer === undefined ? last.get(path) : answer;
    },
  };
}

// A second edit replaces the in-flight request. Only its final answer reaches the bus.
function beginReload(
  reloads: Set<Reload>,
  kind: KindReads,
  path: string,
  pending: WorkCount,
  owner: () => void
): void {
  for (const active of reloads)
    if (active.kind === kind && active.path === path && active.owner === owner) return;
  reloads.add({ kind, path, owner, finish: pending.begin() });
}

function failureOf(value: CachedFile<object>) {
  const outcome = value as CachedFile<LoadOutcome>;
  return outcome?.isFailed ? outcome : undefined;
}
